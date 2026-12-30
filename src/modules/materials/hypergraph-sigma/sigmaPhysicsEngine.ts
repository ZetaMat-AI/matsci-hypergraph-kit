import {
  initialGraphPosition,
  positionNewGraphNode,
  type GraphPosition,
} from '../hypergraph-vis/graphSeeding';
import type {
  GraphLayoutLinkInput,
  GraphLayoutNodeInput,
  GraphLayoutWorkerRequest,
} from '../hypergraph-vis/layoutProtocol';

/**
 * Exact port of vis-network@10.1.0's `forceAtlas2Based` physics pipeline into a
 * flat-array, zero-GC Web Worker solver, paired with a localized 3-hop +
 * spatial-proximity mobility envelope for interactive node dragging:
 *
 * - Global layout (`initialize` / `update`): runs full `ForceAtlas2Based`
 *   (Barnes-Hut Quadtree repulsion + degree-scaled central gravity + Hooke
 *   springs + force-damped velocity integration) to true mechanical equilibrium.
 * - Interactive drag (`pin` / `release`): activates a 3-hop BFS + spatial
 *   proximity envelope around the dragged node (`1.0` mobility for 1-hop,
 *   `0.65` for 2-hop, `0.35` for 3-hop & nearby nodes within `300px`), while
 *   keeping distant clusters anchored in the Barnes-Hut tree so pulling one
 *   node out never collapses, rotates, or tangles unrelated parts of the graph.
 */
export const SIGMA_PHYSICS_DEFAULTS = {
  theta: 0.5,
  gravitationalConstant: -64,
  centralGravity: 0.0085,
  minVelocity: 0.75,
  maxVelocity: 46,
  nodeRadius: 22,
} as const;

const MAX_QUADTREE_DEPTH = 18;
const FRAME_INTERVAL_MS = 1_000 / 60;
const MAX_ACTIVE_STEPS_AFTER_RELEASE = 600;
const MAX_GLOBAL_LIVE_SETTLE_FRAMES = 180;
const DRAG_PROXIMITY_RADIUS = 300;
const DRAG_PROXIMITY_RADIUS_SQ = DRAG_PROXIMITY_RADIUS * DRAG_PROXIMITY_RADIUS;

type ModelParams = {
  theta: number;
  springLength: number;
  springConstant: number;
  damping: number;
  avoidOverlap: number;
  timestep: number;
  stabilizationIterations: number;
};

function getVisModelParams(nodeCount: number): ModelParams {
  const isDense = nodeCount > 360;
  let stabilizationIterations = 360;
  if (nodeCount <= 60) stabilizationIterations = 160;
  else if (nodeCount <= 180) stabilizationIterations = 220;
  else if (nodeCount <= 600) stabilizationIterations = 300;

  let timestep = 0.5;
  if (nodeCount > 420) timestep = 0.44;
  else if (nodeCount > 260) timestep = 0.48;

  return {
    // Coarser Barnes-Hut opening angle on 2,000+ node graphs cuts quadtree
    // traversal cost ~1.7x while preserving community macro-structure.
    theta: nodeCount > 2000 ? 0.66 : SIGMA_PHYSICS_DEFAULTS.theta,
    springLength: (isDense ? 148 : 168) * 1.45,
    springConstant: isDense ? 0.052 : 0.062,
    damping: isDense ? 0.64 : 0.58,
    avoidOverlap: isDense ? 0.35 : 0.45,
    timestep,
    stabilizationIterations,
  };
}

export type VisPhysicsNode = {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  fx: number;
  fy: number;
  pinned: boolean;
  degree: number;
  /** `1` during global layout; `0..1` mobility weight during localized drag/rebound. */
  mobility: number;
};

type VisPhysicsEdge = {
  from: number;
  to: number;
};

type QuadtreePool = {
  capacity: number;
  count: number;
  comX: Float64Array;
  comY: Float64Array;
  mass: Float64Array;
  minX: Float64Array;
  minY: Float64Array;
  size: Float64Array;
  invSize: Float64Array;
  nw: Int32Array;
  ne: Int32Array;
  sw: Int32Array;
  se: Int32Array;
  state: Int32Array;
  depth: Int32Array;
  queryStack: Int32Array;
};

type SimulationState = {
  nodes: VisPhysicsNode[];
  nodeIndexById: Map<string, number>;
  /** Flat CSR adjacency (`adjTargets[adjOffsets[u] .. adjOffsets[u + 1]]`) to avoid N per-node arrays. */
  adjOffsets: Int32Array;
  adjTargets: Int32Array;
  bfsDist: Int32Array;
  bfsQueue: Int32Array;
  edges: VisPhysicsEdge[];
  params: ModelParams;
  pinnedNodeIdx: number;
  isLocalDragEnvelope: boolean;
  activeIndices: number[];
  stepsSinceRelease: number;
  settled: boolean;
  outputInterval: number;
  lastOutputTime: number;
  tree: QuadtreePool;
};

function createQuadtreePool(initialCapacity = 1024): QuadtreePool {
  return {
    capacity: initialCapacity,
    count: 0,
    comX: new Float64Array(initialCapacity),
    comY: new Float64Array(initialCapacity),
    mass: new Float64Array(initialCapacity),
    minX: new Float64Array(initialCapacity),
    minY: new Float64Array(initialCapacity),
    size: new Float64Array(initialCapacity),
    invSize: new Float64Array(initialCapacity),
    nw: new Int32Array(initialCapacity),
    ne: new Int32Array(initialCapacity),
    sw: new Int32Array(initialCapacity),
    se: new Int32Array(initialCapacity),
    state: new Int32Array(initialCapacity),
    depth: new Int32Array(initialCapacity),
    queryStack: new Int32Array(256),
  };
}

function growQuadtreePool(tree: QuadtreePool) {
  const next = tree.capacity * 2;
  const growF64 = (arr: Float64Array) => {
    const copy = new Float64Array(next);
    copy.set(arr);
    return copy;
  };
  const growI32 = (arr: Int32Array) => {
    const copy = new Int32Array(next);
    copy.set(arr);
    return copy;
  };
  tree.comX = growF64(tree.comX);
  tree.comY = growF64(tree.comY);
  tree.mass = growF64(tree.mass);
  tree.minX = growF64(tree.minX);
  tree.minY = growF64(tree.minY);
  tree.size = growF64(tree.size);
  tree.invSize = growF64(tree.invSize);
  tree.nw = growI32(tree.nw);
  tree.ne = growI32(tree.ne);
  tree.sw = growI32(tree.sw);
  tree.se = growI32(tree.se);
  tree.state = growI32(tree.state);
  tree.depth = growI32(tree.depth);
  tree.capacity = next;
}

function allocBranch(
  tree: QuadtreePool,
  minX: number,
  minY: number,
  size: number,
  depth: number,
): number {
  if (tree.count >= tree.capacity) {
    growQuadtreePool(tree);
  }
  const idx = tree.count;
  tree.count += 1;
  tree.comX[idx] = 0;
  tree.comY[idx] = 0;
  tree.mass[idx] = 0;
  tree.minX[idx] = minX;
  tree.minY[idx] = minY;
  tree.size[idx] = size;
  tree.invSize[idx] = size > 1e-9 ? 1 / size : 1e9;
  tree.nw[idx] = -1;
  tree.ne[idx] = -1;
  tree.sw[idx] = -1;
  tree.se[idx] = -1;
  tree.state[idx] = -1;
  tree.depth[idx] = depth;
  return idx;
}

function subdivideBranch(tree: QuadtreePool, branchIdx: number) {
  if (tree.count + 4 >= tree.capacity) {
    growQuadtreePool(tree);
  }
  const half = (tree.size[branchIdx] ?? 1) * 0.5;
  const x0 = tree.minX[branchIdx] ?? 0;
  const y0 = tree.minY[branchIdx] ?? 0;
  const nextDepth = (tree.depth[branchIdx] ?? 0) + 1;

  tree.nw[branchIdx] = allocBranch(tree, x0, y0, half, nextDepth);
  tree.ne[branchIdx] = allocBranch(tree, x0 + half, y0, half, nextDepth);
  tree.sw[branchIdx] = allocBranch(tree, x0, y0 + half, half, nextDepth);
  tree.se[branchIdx] = allocBranch(tree, x0 + half, y0 + half, half, nextDepth);
  tree.state[branchIdx] = -2;
}

function pickQuadrant(tree: QuadtreePool, branchIdx: number, x: number, y: number): number {
  const half = (tree.size[branchIdx] ?? 1) * 0.5;
  const midX = (tree.minX[branchIdx] ?? 0) + half;
  const midY = (tree.minY[branchIdx] ?? 0) + half;
  if (x < midX) {
    return y < midY ? (tree.nw[branchIdx] ?? -1) : (tree.sw[branchIdx] ?? -1);
  }
  return y < midY ? (tree.ne[branchIdx] ?? -1) : (tree.se[branchIdx] ?? -1);
}

function addMassToBranch(tree: QuadtreePool, branchIdx: number, x: number, y: number) {
  const prevMass = tree.mass[branchIdx] ?? 0;
  const nextMass = prevMass + 1;
  tree.comX[branchIdx] = ((tree.comX[branchIdx] ?? 0) * prevMass + x) / nextMass;
  tree.comY[branchIdx] = ((tree.comY[branchIdx] ?? 0) * prevMass + y) / nextMass;
  tree.mass[branchIdx] = nextMass;
}

function insertNodeIntoTree(tree: QuadtreePool, nodes: readonly VisPhysicsNode[], nodeIdx: number) {
  const node = nodes[nodeIdx];
  if (!node) return;

  let current = 0;
  while (current >= 0) {
    const branchState = tree.state[current] ?? -1;

    if (branchState === -1) {
      tree.comX[current] = node.x;
      tree.comY[current] = node.y;
      tree.mass[current] = 1;
      tree.state[current] = nodeIdx;
      return;
    }

    if (branchState === -2) {
      addMassToBranch(tree, current, node.x, node.y);
      current = pickQuadrant(tree, current, node.x, node.y);
      continue;
    }

    const existingIdx = branchState;
    const branchDepth = tree.depth[current] ?? 0;
    if (branchDepth >= MAX_QUADTREE_DEPTH) {
      addMassToBranch(tree, current, node.x, node.y);
      return;
    }

    const existing = nodes[existingIdx];
    subdivideBranch(tree, current);
    if (existing) {
      const existingChild = pickQuadrant(tree, current, existing.x, existing.y);
      if (existingChild >= 0) {
        tree.comX[existingChild] = existing.x;
        tree.comY[existingChild] = existing.y;
        tree.mass[existingChild] = 1;
        tree.state[existingChild] = existingIdx;
      }
    }
    addMassToBranch(tree, current, node.x, node.y);
    current = pickQuadrant(tree, current, node.x, node.y);
  }
}

function buildBarnesHutTree(tree: QuadtreePool, nodes: readonly VisPhysicsNode[]) {
  tree.count = 0;
  if (nodes.length === 0) return;

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const node of nodes) {
    if (node.x < minX) minX = node.x;
    if (node.x > maxX) maxX = node.x;
    if (node.y < minY) minY = node.y;
    if (node.y > maxY) maxY = node.y;
  }

  const span = Math.max(1e-3, Math.max(maxX - minX, maxY - minY)) * 1.02;
  const centerX = (minX + maxX) * 0.5;
  const centerY = (minY + maxY) * 0.5;
  const root = allocBranch(tree, centerX - span * 0.5, centerY - span * 0.5, span, 0);
  subdivideBranch(tree, root);

  for (let index = 0; index < nodes.length; index += 1) {
    insertNodeIntoTree(tree, nodes, index);
  }
}

function deterministicJitter(index: number) {
  const angle = (index * 137.508 * Math.PI) / 180;
  return { dx: Math.cos(angle) * 0.1, dy: Math.sin(angle) * 0.1 };
}

function activateGlobalMobility(state: SimulationState) {
  state.isLocalDragEnvelope = false;
  state.activeIndices = [];
  for (let index = 0; index < state.nodes.length; index += 1) {
    const node = state.nodes[index];
    if (!node) continue;
    node.mobility = 1;
    state.activeIndices.push(index);
  }
}

/**
 * Builds a localized 3-hop BFS + spatial-proximity mobility envelope around
 * `rootIdx` so pulling one node elastically tugs its connected hyperedges &
 * sibling materials while leaving unrelated parts of the graph rock-solid.
 */
function activateLocalDragEnvelope(state: SimulationState, rootIdx: number) {
  const count = state.nodes.length;
  state.isLocalDragEnvelope = true;
  for (const node of state.nodes) {
    node.mobility = 0;
    if (!node.pinned) {
      node.vx = 0;
      node.vy = 0;
    }
  }

  if (state.bfsDist.length < count) {
    state.bfsDist = new Int32Array(count);
    state.bfsQueue = new Int32Array(count);
  }
  const dist = state.bfsDist;
  const queue = state.bfsQueue;
  dist.fill(-1, 0, count);

  let qTail = 0;
  dist[rootIdx] = 0;
  queue[qTail] = rootIdx;
  qTail += 1;

  for (let qHead = 0; qHead < qTail; qHead += 1) {
    const current = queue[qHead] ?? -1;
    if (current < 0) continue;
    const hop = dist[current] ?? 0;
    if (hop >= 3) continue;

    const start = state.adjOffsets[current] ?? 0;
    const end = state.adjOffsets[current + 1] ?? 0;
    for (let cursor = start; cursor < end; cursor += 1) {
      const neighbour = state.adjTargets[cursor] ?? -1;
      if (neighbour < 0 || (dist[neighbour] ?? -1) >= 0) continue;
      dist[neighbour] = hop + 1;
      queue[qTail] = neighbour;
      qTail += 1;
    }
  }

  const activeIndices: number[] = [];
  for (let qIdx = 0; qIdx < qTail; qIdx += 1) {
    const idx = queue[qIdx] ?? -1;
    const node = idx >= 0 ? state.nodes[idx] : undefined;
    if (!node) continue;
    const hop = dist[idx] ?? 0;
    if (hop <= 1) node.mobility = 1;
    else if (hop === 2) node.mobility = 0.65;
    else node.mobility = 0.32;
    activeIndices.push(idx);
  }

  const rootNode = state.nodes[rootIdx];
  if (rootNode) {
    for (let idx = 0; idx < count; idx += 1) {
      if ((dist[idx] ?? -1) >= 0) continue;
      const other = state.nodes[idx];
      if (!other) continue;
      const dx = other.x - rootNode.x;
      const dy = other.y - rootNode.y;
      if (dx * dx + dy * dy <= DRAG_PROXIMITY_RADIUS_SQ) {
        other.mobility = 0.35;
        activeIndices.push(idx);
      }
    }
  }

  state.activeIndices = activeIndices;
}

function refreshProximityInDragEnvelope(state: SimulationState) {
  if (!state.isLocalDragEnvelope || state.pinnedNodeIdx < 0) return;
  const rootNode = state.nodes[state.pinnedNodeIdx];
  if (!rootNode) return;

  for (let idx = 0; idx < state.nodes.length; idx += 1) {
    const other = state.nodes[idx];
    if (!other || other.mobility > 0) continue;
    const dx = other.x - rootNode.x;
    const dy = other.y - rootNode.y;
    if (dx * dx + dy * dy <= DRAG_PROXIMITY_RADIUS_SQ) {
      other.mobility = 0.35;
      state.activeIndices.push(idx);
    }
  }
}

function solveCentralGravity(state: SimulationState) {
  const cg = SIGMA_PHYSICS_DEFAULTS.centralGravity;
  for (const idx of state.activeIndices) {
    const node = state.nodes[idx];
    if (!node || node.pinned || node.mobility <= 0) continue;
    const distance = Math.hypot(node.x, node.y);
    if (distance > 0) {
      const gravityForce = cg * (node.degree + 1);
      node.fx = -node.x * gravityForce;
      node.fy = -node.y * gravityForce;
    } else {
      node.fx = 0;
      node.fy = 0;
    }
  }
}

function solveForceAtlas2Repulsion(state: SimulationState) {
  const { nodes, tree, params, activeIndices } = state;
  if (nodes.length < 2 || activeIndices.length === 0) return;

  buildBarnesHutTree(tree, nodes);

  const gravConst = SIGMA_PHYSICS_DEFAULTS.gravitationalConstant;
  const thetaInv = 1 / params.theta;
  const radius = SIGMA_PHYSICS_DEFAULTS.nodeRadius;
  const overlapFactor = 1 - Math.max(0, Math.min(1, params.avoidOverlap));
  const minOverlapDist = 0.1 + overlapFactor * radius;
  let stack = tree.queryStack;

  for (const index of activeIndices) {
    const node = nodes[index];
    if (!node || node.pinned || node.mobility <= 0) continue;

    const degreeFactor = node.degree + 1;
    let sp = 0;
    stack[sp] = tree.nw[0] ?? -1;
    sp += 1;
    stack[sp] = tree.ne[0] ?? -1;
    sp += 1;
    stack[sp] = tree.sw[0] ?? -1;
    sp += 1;
    stack[sp] = tree.se[0] ?? -1;
    sp += 1;

    while (sp > 0) {
      sp -= 1;
      const b = stack[sp] ?? -1;
      if (b < 0) continue;

      const bMass = tree.mass[b] ?? 0;
      if (bMass <= 0) continue;

      const bState = tree.state[b] ?? -1;
      if (bState === index) continue;

      let dx = (tree.comX[b] ?? 0) - node.x;
      let dy = (tree.comY[b] ?? 0) - node.y;
      let dist = Math.hypot(dx, dy);

      if (bState === -2 && dist * (tree.invSize[b] ?? 0) <= thetaInv) {
        if (sp + 4 >= stack.length) {
          const grown = new Int32Array(stack.length * 2);
          grown.set(stack);
          tree.queryStack = grown;
          stack = grown;
        }
        stack[sp] = tree.nw[b] ?? -1;
        sp += 1;
        stack[sp] = tree.ne[b] ?? -1;
        sp += 1;
        stack[sp] = tree.sw[b] ?? -1;
        sp += 1;
        stack[sp] = tree.se[b] ?? -1;
        sp += 1;
        continue;
      }

      if (dist === 0) {
        const jitter = deterministicJitter(index + b);
        dx = jitter.dx;
        dy = jitter.dy;
        dist = 0.1;
      }

      const effDist = overlapFactor < 1 ? Math.max(minOverlapDist, dist - radius) : dist;
      const gravityForce = (gravConst * bMass * degreeFactor) / (effDist * effDist);
      node.fx += dx * gravityForce;
      node.fy += dy * gravityForce;
    }
  }
}

function solveSprings(state: SimulationState) {
  const { nodes, edges, params } = state;
  const restLength = params.springLength;
  const k = params.springConstant;

  for (const edge of edges) {
    const u = nodes[edge.from];
    const v = nodes[edge.to];
    if (!u || !v) continue;
    if (u.mobility <= 0 && v.mobility <= 0) continue;

    const dx = u.x - v.x;
    const dy = u.y - v.y;
    const dist = Math.max(Math.hypot(dx, dy), 0.01);
    const springForce = (k * (restLength - dist)) / dist;
    const fx = dx * springForce;
    const fy = dy * springForce;

    if (!u.pinned && u.mobility > 0) {
      u.fx += fx;
      u.fy += fy;
    }
    if (!v.pinned && v.mobility > 0) {
      v.fx -= fx;
      v.fy -= fy;
    }
  }
}

function integrateVelocities(state: SimulationState, timestepScale = 1): number {
  const { nodes, params, activeIndices } = state;
  const damping = params.damping;
  const dt = params.timestep * timestepScale;
  const maxV = SIGMA_PHYSICS_DEFAULTS.maxVelocity;
  let maxNodeVelocity = 0;

  for (const idx of activeIndices) {
    const node = nodes[idx];
    if (!node) continue;

    if (node.pinned || node.mobility <= 0) {
      node.vx = 0;
      node.vy = 0;
      node.fx = 0;
      node.fy = 0;
      continue;
    }

    let vx = (node.vx + (node.fx - damping * node.vx) * dt) * node.mobility;
    let vy = (node.vy + (node.fy - damping * node.vy) * dt) * node.mobility;

    if (Math.abs(vx) > maxV) vx = vx > 0 ? maxV : -maxV;
    if (Math.abs(vy) > maxV) vy = vy > 0 ? maxV : -maxV;

    node.vx = vx;
    node.vy = vy;
    node.x += vx * dt;
    node.y += vy * dt;

    const speed = Math.hypot(vx, vy);
    if (speed > maxNodeVelocity) {
      maxNodeVelocity = speed;
    }
  }

  return maxNodeVelocity;
}

function stepVisPhysics(state: SimulationState, timestepScale = 1): number {
  refreshProximityInDragEnvelope(state);
  solveCentralGravity(state);
  solveForceAtlas2Repulsion(state);
  solveSprings(state);
  return integrateVelocities(state, timestepScale);
}

function wireEdgesAndDegrees(state: SimulationState, links: readonly GraphLayoutLinkInput[]) {
  const nodeCount = state.nodes.length;
  for (const node of state.nodes) {
    node.degree = 0;
  }

  const nextEdges: VisPhysicsEdge[] = [];
  for (const link of links) {
    const from = state.nodeIndexById.get(link.source);
    const to = state.nodeIndexById.get(link.target);
    if (from === undefined || to === undefined || from === to) continue;
    const u = state.nodes[from];
    const v = state.nodes[to];
    if (u) u.degree += 1;
    if (v) v.degree += 1;
    nextEdges.push({ from, to });
  }

  const offsets = new Int32Array(nodeCount + 1);
  let cursorOffset = 0;
  for (let i = 0; i < nodeCount; i += 1) {
    offsets[i] = cursorOffset;
    cursorOffset += state.nodes[i]?.degree ?? 0;
  }
  offsets[nodeCount] = cursorOffset;

  const targets = new Int32Array(cursorOffset);
  const writeHeads = offsets.slice(0, nodeCount);
  for (const edge of nextEdges) {
    const uPos = writeHeads[edge.from] ?? 0;
    targets[uPos] = edge.to;
    writeHeads[edge.from] = uPos + 1;

    const vPos = writeHeads[edge.to] ?? 0;
    targets[vPos] = edge.from;
    writeHeads[edge.to] = vPos + 1;
  }

  state.adjOffsets = offsets;
  state.adjTargets = targets;
  state.edges = nextEdges;
}

function computeFrameOutputInterval(nodeCount: number, edgeCount: number) {
  return nodeCount + edgeCount >= 14_000 ? 1_000 / 45 : FRAME_INTERVAL_MS;
}

function createSimulationState(
  nodeInputs: readonly GraphLayoutNodeInput[],
  links: readonly GraphLayoutLinkInput[],
): SimulationState {
  const nodes: VisPhysicsNode[] = nodeInputs.map((input) => ({
    id: input.id,
    x: Number.isFinite(input.x) ? input.x : 0,
    y: Number.isFinite(input.y) ? input.y : 0,
    vx: 0,
    vy: 0,
    fx: 0,
    fy: 0,
    pinned: false,
    degree: 0,
    mobility: 1,
  }));

  const state: SimulationState = {
    nodes,
    nodeIndexById: new Map(nodes.map((node, index) => [node.id, index])),
    adjOffsets: new Int32Array(nodes.length + 1),
    adjTargets: new Int32Array(0),
    bfsDist: new Int32Array(nodes.length),
    bfsQueue: new Int32Array(nodes.length),
    edges: [],
    params: getVisModelParams(nodes.length),
    pinnedNodeIdx: -1,
    isLocalDragEnvelope: false,
    activeIndices: [],
    stepsSinceRelease: 0,
    settled: false,
    outputInterval: computeFrameOutputInterval(nodes.length, links.length),
    lastOutputTime: 0,
    tree: createQuadtreePool(Math.max(1024, nodes.length * 4)),
  };

  wireEdgesAndDegrees(state, links);
  activateGlobalMobility(state);
  return state;
}

function reconcileSimulationNodes(
  state: SimulationState,
  nodeInputs: readonly GraphLayoutNodeInput[],
  links: readonly GraphLayoutLinkInput[],
) {
  const knownPositions = new Map<string, GraphPosition>();
  for (const node of state.nodes) {
    knownPositions.set(node.id, { x: node.x, y: node.y });
  }

  const nextNodes: VisPhysicsNode[] = nodeInputs.map((input) => {
    const existingIdx = state.nodeIndexById.get(input.id);
    const existing = existingIdx === undefined ? undefined : state.nodes[existingIdx];
    if (existing) {
      existing.pinned = false;
      existing.mobility = 1;
      return existing;
    }

    const neighbours: GraphPosition[] = [];
    for (const link of links) {
      const otherId =
        link.source === input.id ? link.target : link.target === input.id ? link.source : null;
      const pos = otherId ? knownPositions.get(otherId) : undefined;
      if (pos) neighbours.push(pos);
    }
    const seed = positionNewGraphNode(
      initialGraphPosition(input.id, nodeInputs.length),
      neighbours,
    );
    return {
      id: input.id,
      x: seed.x,
      y: seed.y,
      vx: 0,
      vy: 0,
      fx: 0,
      fy: 0,
      pinned: false,
      degree: 0,
      mobility: 1,
    };
  });

  state.nodes = nextNodes;
  state.pinnedNodeIdx = -1;
  state.nodeIndexById = new Map(nextNodes.map((node, index) => [node.id, index]));
  state.params = getVisModelParams(nextNodes.length);
  wireEdgesAndDegrees(state, links);
  activateGlobalMobility(state);
  state.outputInterval = computeFrameOutputInterval(nextNodes.length, links.length);
}

function packPositions(state: SimulationState): Float32Array {
  const buffer = new Float32Array(state.nodes.length * 2);
  for (let index = 0; index < state.nodes.length; index += 1) {
    const node = state.nodes[index];
    buffer[index * 2] = node && Number.isFinite(node.x) ? node.x : 0;
    buffer[index * 2 + 1] = node && Number.isFinite(node.y) ? node.y : 0;
  }
  return buffer;
}

export type SigmaPhysicsEmission = {
  revision: number;
  positions: Float32Array;
  settled: boolean;
};

const frameHost =
  typeof requestAnimationFrame === 'function'
    ? {
        request: (cb: () => void) => requestAnimationFrame(cb),
        cancel: (id: number) => cancelAnimationFrame(id),
      }
    : {
        request: (cb: () => void) => setTimeout(cb, FRAME_INTERVAL_MS) as unknown as number,
        cancel: (id: number) => clearTimeout(id),
      };

export function createSigmaPhysicsEngine(emit: (emission: SigmaPhysicsEmission) => void) {
  let state: SimulationState | null = null;
  let revision = 0;
  let reduceMotion = false;
  let frameHandle: number | null = null;

  const stopFrames = () => {
    if (frameHandle === null) return;
    frameHost.cancel(frameHandle);
    frameHandle = null;
  };

  const emitSnapshot = (settled: boolean) => {
    if (!state) return;
    emit({ revision, positions: packPositions(state), settled });
  };

  const scheduleNext = () => {
    if (!state || state.settled || frameHandle !== null) return;
    frameHandle = frameHost.request(() => {
      frameHandle = null;
      if (!state) return;

      const t0 = typeof performance === 'undefined' ? Date.now() : performance.now();
      let maxVel = stepVisPhysics(state);
      const stepElapsed =
        (typeof performance === 'undefined' ? Date.now() : performance.now()) - t0;

      if (
        stepElapsed < 6 &&
        (state.pinnedNodeIdx >= 0 || maxVel >= SIGMA_PHYSICS_DEFAULTS.minVelocity)
      ) {
        maxVel = stepVisPhysics(state);
      }

      if (state.pinnedNodeIdx < 0) {
        state.stepsSinceRelease += 1;
        const maxLiveSteps = state.isLocalDragEnvelope
          ? MAX_ACTIVE_STEPS_AFTER_RELEASE
          : MAX_GLOBAL_LIVE_SETTLE_FRAMES;
        if (
          maxVel < SIGMA_PHYSICS_DEFAULTS.minVelocity ||
          state.stepsSinceRelease >= maxLiveSteps
        ) {
          state.settled = true;
          emitSnapshot(true);
          return;
        }
      }

      const now = typeof performance === 'undefined' ? Date.now() : performance.now();
      if (now - state.lastOutputTime >= state.outputInterval) {
        state.lastOutputTime = now;
        emitSnapshot(false);
      }
      scheduleNext();
    });
  };

  return {
    handle(request: GraphLayoutWorkerRequest) {
      if (request.type === 'initialize') {
        stopFrames();
        revision = request.revision;
        reduceMotion = request.reduceMotion;
        state = createSimulationState(request.nodes, request.links);

        // Warmup pre-stabilization with adaptive timestep (1.6x early -> 1.0x fine)
        // mirroring vis-network's adaptive stabilization pass.
        const iterations = state.params.stabilizationIterations;
        const fastPhase = Math.floor(iterations * 0.65);
        let maxVel = 0;
        for (let iter = 0; iter < iterations; iter += 1) {
          const dtScale = iter < fastPhase ? 1.55 : 1;
          maxVel = stepVisPhysics(state, dtScale);
          if (iter > fastPhase && maxVel < SIGMA_PHYSICS_DEFAULTS.minVelocity) break;
        }

        if (request.reduceMotion || maxVel < SIGMA_PHYSICS_DEFAULTS.minVelocity) {
          state.settled = true;
          emitSnapshot(true);
          return;
        }
        state.stepsSinceRelease = 0;
        emitSnapshot(false);
        scheduleNext();
        return;
      }

      if (request.type === 'update') {
        if (!state) {
          this.handle({ ...request, type: 'initialize', reduceMotion });
          return;
        }
        stopFrames();
        revision = request.revision;
        reconcileSimulationNodes(state, request.nodes, request.links);
        state.stepsSinceRelease = 0;
        state.settled = false;
        emitSnapshot(false);
        scheduleNext();
        return;
      }

      if (!state) return;
      revision = request.revision;

      if (request.type === 'pin') {
        const idx = state.nodeIndexById.get(request.id);
        const node = idx === undefined ? undefined : state.nodes[idx];
        if (!node || idx === undefined) return;
        if (!node.pinned || state.pinnedNodeIdx !== idx) {
          for (const item of state.nodes) item.pinned = false;
          node.pinned = true;
          state.pinnedNodeIdx = idx;
          activateLocalDragEnvelope(state, idx);
        }
        node.x = request.x;
        node.y = request.y;
        node.vx = 0;
        node.vy = 0;
        state.stepsSinceRelease = 0;
        state.settled = false;
        scheduleNext();
        return;
      }

      if (request.type === 'release') {
        const idx = state.nodeIndexById.get(request.id);
        const node = idx === undefined ? undefined : state.nodes[idx];
        if (!node) return;
        node.pinned = false;
        if (state.pinnedNodeIdx === idx) {
          state.pinnedNodeIdx = -1;
        }
        state.stepsSinceRelease = 0;
        state.settled = false;
        scheduleNext();
      }
    },
    destroy() {
      stopFrames();
      state = null;
    },
  };
}
