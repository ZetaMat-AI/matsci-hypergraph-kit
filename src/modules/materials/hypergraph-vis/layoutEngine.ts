import { initialGraphPosition, positionNewGraphNode, type GraphPosition } from './graphSeeding';
import {
  graphLayoutOutputInterval,
  resolveGraphLayoutLinks,
  type GraphLayoutLinkInput,
  type GraphLayoutNodeInput,
  type GraphLayoutWorkerRequest,
} from './layoutProtocol';

/**
 * A self-contained force-directed layout engine, written by hand because
 * vis-network@10.1.0 keeps its own solvers (`ForceAtlas2BasedRepulsionSolver`,
 * `SpringSolver`, `peer/esm/vis-network.mjs:24689-25360`) inside the bundle and
 * does not export them, and because pulling in d3-force would change the
 * shipping dependency set for an opt-in feature.
 *
 * The force model follows d3-force, force by force:
 *
 *  - `forceX(0).strength(0.1)` + `forceY(0).strength(0.1)` (centering)
 *  - `forceLink()` with a degree-derived strength and a 250px rest distance
 *  - `forceManyBody().strength(-1000).distanceMin(30)` (repulsion)
 *  - `forceCollide().radius(60).strength(0.5)`
 *
 * Order matters: collision runs last, so no later force can reintroduce overlap
 * within the same tick (relationship-graph-react/src/layout-engine.ts:114-115).
 * Repulsion and collision both use a uniform grid instead of d3's quadtree,
 * which keeps a tick roughly linear in the node count.
 *
 * Ported from relationship-graph-react/src/layout-engine.ts:1-244; deviations
 * are called out where they happen. Nothing in this module touches the DOM or
 * the worker API, and only `createGraphLayoutEngine` schedules frames.
 */

/**
 * Force model, aligned field by field with
 * relationship-graph-react/src/layout.ts:2-8 (`GRAPH_FORCE_DEFAULTS`).
 */
export const GRAPH_LAYOUT_FORCE_DEFAULTS = {
  centerStrength: 0.1,
  collisionRadius: 60,
  collisionStrength: 0.5,
  linkDistance: 250,
  repelStrength: -1_000,
  repelDistanceMin: 30,
} as const;

/** d3-force convergence constants, see relationship-graph-react/src/layout-engine.ts:31-33. */
export const GRAPH_LAYOUT_SIMULATION_TICK_COUNT = 300;
export const GRAPH_LAYOUT_INITIAL_TICK_COUNT = 80;
export const GRAPH_LAYOUT_UPDATE_ALPHA = 0.35;
export const GRAPH_LAYOUT_PIN_ALPHA = 0.4;
export const GRAPH_LAYOUT_PIN_ALPHA_TARGET = 0.25;
export const GRAPH_LAYOUT_VELOCITY_DECAY = 0.4;
export const GRAPH_LAYOUT_ALPHA_MIN = 0.001;
export const GRAPH_LAYOUT_FRAME_INTERVAL = 1_000 / 60;

/**
 * Roughly how many nodes one repulsion cell should hold. The cell size follows
 * the current spread instead of being fixed, so the truncated 3x3 neighbourhood
 * stays a constant amount of work whether the graph is packed into a hundred
 * units or spread over ten thousand.
 */
const REPULSION_NEIGHBOURS_PER_CELL = 8;

/** Hard ceiling on grid cells: coarsen the grid rather than allocate forever. */
const REPULSION_MAXIMUM_CELLS = 1 << 20;

export type GraphLayoutEngineNode = {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  fx: number | null;
  fy: number | null;
};

type GraphLayoutEngineLink = {
  source: number;
  target: number;
  distance: number;
  strength: number;
  /** d3-force link bias: how much of the correction the target absorbs. */
  bias: number;
};

type LayoutNeighbourGrid = {
  cellSize: number;
  originX: number;
  originY: number;
  columns: number;
  rows: number;
  /** Offset of each cell's slice inside `items`, plus a trailing total. */
  starts: Int32Array;
  /** Node indices grouped by cell. */
  items: Int32Array;
  /** Scratch counters, reused as the placement cursor while building. */
  counts: Int32Array;
  cellCapacity: number;
};

export type GraphLayoutSimulationState = {
  nodes: GraphLayoutEngineNode[];
  nodeIndexById: Map<string, number>;
  links: GraphLayoutEngineLink[];
  alpha: number;
  alphaTarget: number;
  alphaDecay: number;
  velocityDecay: number;
  outputInterval: number;
  lastOutputTime: number;
  reduceMotion: boolean;
  settled: boolean;
  /** Grid input buffers, kept between ticks so a tick allocates almost nothing. */
  scratchX: Float64Array;
  scratchY: Float64Array;
  grid: LayoutNeighbourGrid;
};

/* -------------------------------------------------------------------------- */
/* Spatial grid                                                               */
/* -------------------------------------------------------------------------- */

function createNeighbourGrid(): LayoutNeighbourGrid {
  return {
    cellSize: 1,
    originX: 0,
    originY: 0,
    columns: 0,
    rows: 0,
    starts: new Int32Array(1),
    items: new Int32Array(0),
    counts: new Int32Array(0),
    cellCapacity: 0,
  };
}

/**
 * Counting-sort bucket grid: O(n) to build, O(1) per cell lookup, no per-node
 * allocation. This is what replaces d3's quadtree; the 3x3 window each force
 * scans spans `2 * cellSize`, so a caller that sizes cells at its interaction
 * radius never misses a neighbour inside that radius.
 */
function buildNeighbourGrid(
  grid: LayoutNeighbourGrid,
  xs: Float64Array,
  ys: Float64Array,
  count: number,
  cellSize: number,
) {
  if (count === 0) {
    grid.columns = 0;
    grid.rows = 0;
    return;
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < count; index += 1) {
    const x = xs[index];
    const y = ys[index];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  let size = Math.max(1e-6, cellSize);
  let columns = Math.floor((maxX - minX) / size) + 1;
  let rows = Math.floor((maxY - minY) / size) + 1;
  if (columns * rows > REPULSION_MAXIMUM_CELLS) {
    size *= Math.sqrt((columns * rows) / REPULSION_MAXIMUM_CELLS);
    columns = Math.floor((maxX - minX) / size) + 1;
    rows = Math.floor((maxY - minY) / size) + 1;
  }

  grid.cellSize = size;
  grid.originX = minX;
  grid.originY = minY;
  grid.columns = Math.max(1, columns);
  grid.rows = Math.max(1, rows);

  const cellCount = grid.columns * grid.rows;
  if (grid.cellCapacity < cellCount + 1) {
    let capacity = Math.max(64, grid.cellCapacity);
    while (capacity < cellCount + 1) capacity *= 2;
    grid.cellCapacity = capacity;
    grid.starts = new Int32Array(capacity + 1);
    grid.counts = new Int32Array(capacity);
  }
  if (grid.items.length < count) {
    grid.items = new Int32Array(count);
  }

  grid.counts.fill(0, 0, cellCount);
  for (let index = 0; index < count; index += 1) {
    const cell = gridRow(grid, ys[index]) * grid.columns + gridColumn(grid, xs[index]);
    grid.counts[cell] += 1;
  }

  let offset = 0;
  for (let cell = 0; cell < cellCount; cell += 1) {
    grid.starts[cell] = offset;
    offset += grid.counts[cell];
    grid.counts[cell] = grid.starts[cell];
  }
  grid.starts[cellCount] = offset;

  for (let index = 0; index < count; index += 1) {
    const cell = gridRow(grid, ys[index]) * grid.columns + gridColumn(grid, xs[index]);
    grid.items[grid.counts[cell]] = index;
    grid.counts[cell] += 1;
  }
}

/** Column of a point, clamped into the built grid. */
function gridColumn(grid: LayoutNeighbourGrid, x: number) {
  return Math.min(grid.columns - 1, Math.max(0, Math.floor((x - grid.originX) / grid.cellSize)));
}

function gridRow(grid: LayoutNeighbourGrid, y: number) {
  return Math.min(grid.rows - 1, Math.max(0, Math.floor((y - grid.originY) / grid.cellSize)));
}

/* -------------------------------------------------------------------------- */
/* Forces                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Deterministic stand-in for d3's `jiggle()`, for coincident nodes that would
 * otherwise divide by zero. The sign alternates with the node index, so two
 * nodes on the exact same spot separate instead of drifting together.
 */
function layoutJiggle(index: number) {
  return (index % 2 === 0 ? 1 : -1) * 1e-6;
}

/** `forceX(0)` + `forceY(0)`: the pull that keeps the graph from flying apart. */
function applyCentering(state: GraphLayoutSimulationState) {
  const strength = GRAPH_LAYOUT_FORCE_DEFAULTS.centerStrength * state.alpha;
  for (const node of state.nodes) {
    node.vx += (0 - node.x) * strength;
    node.vy += (0 - node.y) * strength;
  }
}

/** `forceLink`: springs that settle at `link.distance`. */
function applySprings(state: GraphLayoutSimulationState) {
  const { nodes, links, alpha } = state;

  for (const link of links) {
    const source = nodes[link.source];
    const target = nodes[link.target];

    let dx = target.x + target.vx - source.x - source.vx;
    let dy = target.y + target.vy - source.y - source.vy;
    if (dx === 0) dx = layoutJiggle(link.source);
    if (dy === 0) dy = layoutJiggle(link.target);

    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance === 0) continue;

    const correction = ((distance - link.distance) / distance) * alpha * link.strength;
    dx *= correction;
    dy *= correction;

    const targetShare = link.bias;
    target.vx -= dx * targetShare;
    target.vy -= dy * targetShare;
    source.vx += dx * (1 - targetShare);
    source.vy += dy * (1 - targetShare);
  }
}

/**
 * `forceManyBody` through a grid approximation. Pairs inside the 3x3
 * neighbourhood use d3's exact pairwise law; everything further away is folded
 * into a single body per node, sitting at the centroid of the nodes that were
 * not visited and carrying `farCount * strength` of charge. That keeps the
 * long-range spread a Barnes-Hut tree would produce, without the tree.
 */
function applyRepulsion(state: GraphLayoutSimulationState) {
  const { nodes, grid, alpha } = state;
  const count = nodes.length;
  if (count < 2) return;

  const strength = GRAPH_LAYOUT_FORCE_DEFAULTS.repelStrength;
  const distanceMin = GRAPH_LAYOUT_FORCE_DEFAULTS.repelDistanceMin;
  const distanceMinSquared = distanceMin * distanceMin;

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let totalX = 0;
  let totalY = 0;
  for (let index = 0; index < count; index += 1) {
    const node = nodes[index];
    state.scratchX[index] = node.x;
    state.scratchY[index] = node.y;
    if (node.x < minX) minX = node.x;
    if (node.x > maxX) maxX = node.x;
    if (node.y < minY) minY = node.y;
    if (node.y > maxY) maxY = node.y;
    totalX += node.x;
    totalY += node.y;
  }

  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  const cellSize = Math.max(
    distanceMin,
    Math.sqrt((width * height * REPULSION_NEIGHBOURS_PER_CELL) / count),
  );
  buildNeighbourGrid(grid, state.scratchX, state.scratchY, count, cellSize);

  const applyCharge = (
    node: GraphLayoutEngineNode,
    otherX: number,
    otherY: number,
    charge: number,
    index: number,
  ) => {
    let dx = node.x - otherX;
    let dy = node.y - otherY;
    if (dx === 0) dx = layoutJiggle(index);
    if (dy === 0) dy = layoutJiggle(index + 1);

    let squared = dx * dx + dy * dy;
    if (squared < distanceMinSquared) {
      // d3's distanceMin clamp: the acceleration is capped at
      // `|strength| / distanceMin` instead of exploding as two nodes converge.
      squared = Math.sqrt(distanceMinSquared * squared);
    }
    const weight = (charge * alpha) / squared;
    node.vx += dx * weight;
    node.vy += dy * weight;
  };

  for (let index = 0; index < count; index += 1) {
    const node = nodes[index];
    let visitedCount = 0;
    let visitedX = 0;
    let visitedY = 0;

    const centerColumn = gridColumn(grid, node.x);
    const centerRow = gridRow(grid, node.y);
    const firstRow = Math.max(0, centerRow - 1);
    const lastRow = Math.min(grid.rows - 1, centerRow + 1);
    const firstColumn = Math.max(0, centerColumn - 1);
    const lastColumn = Math.min(grid.columns - 1, centerColumn + 1);

    for (let row = firstRow; row <= lastRow; row += 1) {
      for (let column = firstColumn; column <= lastColumn; column += 1) {
        const cell = row * grid.columns + column;
        const end = grid.starts[cell + 1];
        for (let cursor = grid.starts[cell]; cursor < end; cursor += 1) {
          const otherIndex = grid.items[cursor];
          if (otherIndex === index) continue;
          const other = nodes[otherIndex];
          visitedCount += 1;
          visitedX += other.x;
          visitedY += other.y;
          applyCharge(node, other.x, other.y, strength, index);
        }
      }
    }

    const farCount = count - visitedCount - 1;
    if (farCount <= 0) continue;

    applyCharge(
      node,
      (totalX - visitedX - node.x) / farCount,
      (totalY - visitedY - node.y) / farCount,
      farCount * strength,
      index,
    );
  }
}

/**
 * `forceCollide`, run last so nothing reintroduces overlap afterwards. Radii are
 * uniform here, so d3's radius-squared mass split is an even one. Both nodes of
 * a pair are corrected in the same pass and every pair is visited once.
 */
function applyCollision(state: GraphLayoutSimulationState) {
  const { nodes, grid } = state;
  const count = nodes.length;
  if (count < 2) return;

  const radius = GRAPH_LAYOUT_FORCE_DEFAULTS.collisionRadius;
  const strength = GRAPH_LAYOUT_FORCE_DEFAULTS.collisionStrength;
  const combinedRadius = radius * 2;
  const combinedRadiusSquared = combinedRadius * combinedRadius;

  for (let index = 0; index < count; index += 1) {
    const node = nodes[index];
    // d3 collides the *projected* position: where the node is about to be.
    state.scratchX[index] = node.x + node.vx;
    state.scratchY[index] = node.y + node.vy;
  }
  buildNeighbourGrid(grid, state.scratchX, state.scratchY, count, combinedRadius);

  for (let index = 0; index < count; index += 1) {
    const node = nodes[index];
    const x = state.scratchX[index];
    const y = state.scratchY[index];

    const centerColumn = gridColumn(grid, x);
    const centerRow = gridRow(grid, y);
    const firstRow = Math.max(0, centerRow - 1);
    const lastRow = Math.min(grid.rows - 1, centerRow + 1);
    const firstColumn = Math.max(0, centerColumn - 1);
    const lastColumn = Math.min(grid.columns - 1, centerColumn + 1);

    for (let row = firstRow; row <= lastRow; row += 1) {
      for (let column = firstColumn; column <= lastColumn; column += 1) {
        const cell = row * grid.columns + column;
        const end = grid.starts[cell + 1];
        for (let cursor = grid.starts[cell]; cursor < end; cursor += 1) {
          const otherIndex = grid.items[cursor];
          if (otherIndex <= index) continue;
          const other = nodes[otherIndex];

          let dx = x - state.scratchX[otherIndex];
          let dy = y - state.scratchY[otherIndex];
          if (dx === 0) dx = layoutJiggle(index);
          if (dy === 0) dy = layoutJiggle(otherIndex);

          const squared = dx * dx + dy * dy;
          if (squared >= combinedRadiusSquared) continue;

          const distance = Math.sqrt(squared);
          if (distance === 0) continue;

          const overlap = ((combinedRadius - distance) / distance) * strength;
          dx *= overlap;
          dy *= overlap;

          node.vx += dx * 0.5;
          node.vy += dy * 0.5;
          other.vx -= dx * 0.5;
          other.vy -= dy * 0.5;
        }
      }
    }
  }
}

/**
 * Advances the simulation by exactly one d3-force tick: alpha first, then the
 * forces in their fixed order, then the velocity integration. Fixed nodes snap
 * to their pin and lose their velocity, exactly as d3 does for `fx`/`fy`.
 */
export function stepLayoutSimulation(state: GraphLayoutSimulationState) {
  state.alpha += (state.alphaTarget - state.alpha) * state.alphaDecay;

  applyCentering(state);
  applySprings(state);
  applyRepulsion(state);
  applyCollision(state);

  const { nodes, velocityDecay } = state;
  for (const node of nodes) {
    if (node.fx === null) {
      node.vx *= velocityDecay;
      node.x += node.vx;
    } else {
      node.x = node.fx;
      node.vx = 0;
    }
    if (node.fy === null) {
      node.vy *= velocityDecay;
      node.y += node.vy;
    } else {
      node.y = node.fy;
      node.vy = 0;
    }
  }
}

/** Runs `count` ticks back to back (d3's `simulation.tick(n)`). */
export function tickLayoutSimulation(state: GraphLayoutSimulationState, count: number) {
  for (let index = 0; index < count; index += 1) {
    stepLayoutSimulation(state);
  }
}

/** Wires the current node ids to the resolved links, dropping dangling endpoints. */
export function setLayoutSimulationLinks(
  state: GraphLayoutSimulationState,
  links: readonly GraphLayoutLinkInput[],
) {
  const resolved = resolveGraphLayoutLinks(links);
  const degrees = new Map<string, number>();
  for (const link of resolved) {
    degrees.set(link.source, (degrees.get(link.source) ?? 0) + 1);
    degrees.set(link.target, (degrees.get(link.target) ?? 0) + 1);
  }

  const nextLinks: GraphLayoutEngineLink[] = [];
  for (const link of resolved) {
    const source = state.nodeIndexById.get(link.source);
    const target = state.nodeIndexById.get(link.target);
    // A self loop has no direction to pull in and would divide by zero below.
    if (source === undefined || target === undefined || source === target) continue;

    const sourceDegree = degrees.get(link.source) ?? 1;
    const targetDegree = degrees.get(link.target) ?? 1;
    nextLinks.push({
      source,
      target,
      distance: link.distance ?? GRAPH_LAYOUT_FORCE_DEFAULTS.linkDistance,
      strength: link.strength,
      bias: sourceDegree / (sourceDegree + targetDegree),
    });
  }

  state.links = nextLinks;
}

function ensureScratchCapacity(state: GraphLayoutSimulationState, count: number) {
  if (state.scratchX.length < count) {
    state.scratchX = new Float64Array(count);
    state.scratchY = new Float64Array(count);
  }
}

/**
 * Seeds one node the simulation has not seen yet: next to the centroid of its
 * known neighbours, offset along its deterministic seed angle.
 * relationship-graph-react/src/layout-worker.ts:104-135.
 *
 * The seed comes from the id hash rather than from `input.x`/`input.y`: on an
 * update those coordinates are the caller's *live* positions, which say nothing
 * about where a brand new node belongs.
 */
export function seedLayoutNode(
  input: GraphLayoutNodeInput,
  nodeCount: number,
  links: readonly GraphLayoutLinkInput[],
  positions: ReadonlyMap<string, GraphPosition>,
): GraphPosition {
  const neighbours: GraphPosition[] = [];
  for (const link of links) {
    const neighbourId =
      link.source === input.id ? link.target : link.target === input.id ? link.source : null;
    if (!neighbourId) continue;
    const position = positions.get(neighbourId);
    if (position) neighbours.push(position);
  }

  return positionNewGraphNode(initialGraphPosition(input.id, nodeCount), neighbours);
}

/**
 * The engine's input boundary. A non-finite coordinate would poison the grid
 * bounds and every cell index derived from them, so a caller that hands over a
 * `NaN` position gets the origin for that axis instead of a broken grid.
 */
function finiteCoordinate(value: number) {
  return Number.isFinite(value) ? value : 0;
}

export function createLayoutSimulationState(
  nodeInputs: readonly GraphLayoutNodeInput[],
  links: readonly GraphLayoutLinkInput[],
  reduceMotion = false,
): GraphLayoutSimulationState {
  const nodes: GraphLayoutEngineNode[] = nodeInputs.map((input) => ({
    id: input.id,
    x: finiteCoordinate(input.x),
    y: finiteCoordinate(input.y),
    vx: 0,
    vy: 0,
    fx: null,
    fy: null,
  }));

  const state: GraphLayoutSimulationState = {
    nodes,
    nodeIndexById: new Map(nodes.map((node, index) => [node.id, index])),
    links: [],
    alpha: 1,
    alphaTarget: 0,
    alphaDecay: 1 - GRAPH_LAYOUT_ALPHA_MIN ** (1 / GRAPH_LAYOUT_SIMULATION_TICK_COUNT),
    velocityDecay: GRAPH_LAYOUT_VELOCITY_DECAY,
    outputInterval: graphLayoutOutputInterval(nodes.length, links.length),
    lastOutputTime: 0,
    reduceMotion,
    settled: false,
    scratchX: new Float64Array(nodes.length),
    scratchY: new Float64Array(nodes.length),
    grid: createNeighbourGrid(),
  };

  setLayoutSimulationLinks(state, links);
  return state;
}

/**
 * Reconciles the simulation with a new node set. Nodes that are already mounted
 * keep their object identity, which is what preserves both coordinates and
 * velocities across a data refresh; only genuinely new ids are seeded.
 */
export function reconcileLayoutNodes(
  state: GraphLayoutSimulationState,
  nodeInputs: readonly GraphLayoutNodeInput[],
  links: readonly GraphLayoutLinkInput[],
) {
  const previousNodes = state.nodes;
  const previousIndex = state.nodeIndexById;
  const positions = new Map<string, GraphPosition>();
  for (const node of previousNodes) {
    positions.set(node.id, { x: node.x, y: node.y });
  }

  const nodes: GraphLayoutEngineNode[] = nodeInputs.map((input) => {
    const index = previousIndex.get(input.id);
    if (index !== undefined) return previousNodes[index];

    const seed = seedLayoutNode(input, nodeInputs.length, links, positions);
    return { id: input.id, x: seed.x, y: seed.y, vx: 0, vy: 0, fx: null, fy: null };
  });

  state.nodes = nodes;
  state.nodeIndexById = new Map(nodes.map((node, index) => [node.id, index]));
  ensureScratchCapacity(state, nodes.length);
  setLayoutSimulationLinks(state, links);
  state.outputInterval = graphLayoutOutputInterval(nodes.length, links.length);
}

/** `alpha = max(minAlpha, alpha)` with a cleared target: the d3 `restart()` reheat. */
export function reheatLayoutSimulation(
  state: GraphLayoutSimulationState,
  minAlpha = GRAPH_LAYOUT_UPDATE_ALPHA,
) {
  state.alpha = Math.max(minAlpha, state.alpha);
  state.alphaTarget = 0;
  state.settled = false;
}

export function pinLayoutNode(state: GraphLayoutSimulationState, id: string, x: number, y: number) {
  const index = state.nodeIndexById.get(id);
  if (index === undefined) return;

  const node = state.nodes[index];
  node.fx = x;
  node.fy = y;
  state.alpha = Math.max(GRAPH_LAYOUT_PIN_ALPHA, state.alpha);
  state.alphaTarget = GRAPH_LAYOUT_PIN_ALPHA_TARGET;
  state.settled = false;
}

export function releaseLayoutNode(state: GraphLayoutSimulationState, id: string) {
  const index = state.nodeIndexById.get(id);
  if (index === undefined) return;

  const node = state.nodes[index];
  node.fx = null;
  node.fy = null;
  state.alphaTarget = 0;
}

/**
 * `Float32Array` of `[x0, y0, x1, y1, ...]` in the order of `state.nodes`, which
 * is the order of the last request's nodes. Non-finite coordinates are clamped
 * so a numeric accident cannot blank the canvas.
 */
export function readLayoutPositions(state: GraphLayoutSimulationState): Float32Array {
  const positions = new Float32Array(state.nodes.length * 2);
  for (const [index, node] of state.nodes.entries()) {
    positions[index * 2] = Number.isFinite(node.x) ? node.x : 0;
    positions[index * 2 + 1] = Number.isFinite(node.y) ? node.y : 0;
  }
  return positions;
}

/* -------------------------------------------------------------------------- */
/* Frame scheduling                                                           */
/* -------------------------------------------------------------------------- */

export type GraphLayoutEmission = {
  revision: number;
  positions: Float32Array;
  settled: boolean;
};

export type GraphLayoutEngineOptions = {
  /** Receives every position snapshot the simulation produces. */
  emit(emission: GraphLayoutEmission): void;
};

export type GraphLayoutEngine = {
  handle(request: GraphLayoutWorkerRequest): void;
  /** Stops the simulation and releases its timer. */
  destroy(): void;
};

/**
 * The engine runs in a worker, where there is no `requestAnimationFrame`, and on
 * the main thread after a fallback, where aligning with the paint loop is
 * better. d3-timer makes the same choice.
 */
const layoutFrameHost =
  typeof requestAnimationFrame === 'function'
    ? {
        request: (callback: () => void) => requestAnimationFrame(callback),
        cancel: (handle: number) => cancelAnimationFrame(handle),
      }
    : {
        request: (callback: () => void) =>
          setTimeout(callback, GRAPH_LAYOUT_FRAME_INTERVAL) as unknown as number,
        cancel: (handle: number) => clearTimeout(handle),
      };

function nowMilliseconds() {
  return typeof performance === 'undefined' ? Date.now() : performance.now();
}

/**
 * Owns one simulation and its incremental rewiring. It runs unchanged inside the
 * layout worker and, as a fallback, on the main thread.
 * Ported from relationship-graph-react/src/layout-engine.ts:56-244.
 */
export function createGraphLayoutEngine({ emit }: GraphLayoutEngineOptions): GraphLayoutEngine {
  let state: GraphLayoutSimulationState | null = null;
  let revision = 0;
  let reduceMotion = false;
  let frameHandle: number | null = null;

  const stopFrames = () => {
    if (frameHandle === null) return;
    layoutFrameHost.cancel(frameHandle);
    frameHandle = null;
  };

  const emitPositions = (settled: boolean) => {
    if (!state) return;
    emit({ revision, positions: readLayoutPositions(state), settled });
  };

  function runFrame() {
    frameHandle = null;
    if (!state) return;

    stepLayoutSimulation(state);
    if (state.alpha < GRAPH_LAYOUT_ALPHA_MIN) {
      // Converged: emit the last frame and let the loop stop on its own.
      state.settled = true;
      emitPositions(true);
      return;
    }

    const now = nowMilliseconds();
    if (now - state.lastOutputTime >= state.outputInterval) {
      state.lastOutputTime = now;
      emitPositions(false);
    }
    scheduleFrame();
  }

  function scheduleFrame() {
    if (!state || state.settled || frameHandle !== null) return;
    frameHandle = layoutFrameHost.request(runFrame);
  }

  const initialize = (request: Extract<GraphLayoutWorkerRequest, { type: 'initialize' }>) => {
    stopFrames();
    revision = request.revision;
    reduceMotion = request.reduceMotion;
    state = createLayoutSimulationState(request.nodes, request.links, request.reduceMotion);

    if (request.reduceMotion) {
      tickLayoutSimulation(state, GRAPH_LAYOUT_SIMULATION_TICK_COUNT);
      state.settled = true;
      emitPositions(true);
      return;
    }

    tickLayoutSimulation(state, GRAPH_LAYOUT_INITIAL_TICK_COUNT);
    emitPositions(false);
    scheduleFrame();
  };

  const update = (request: Extract<GraphLayoutWorkerRequest, { type: 'update' }>) => {
    if (!state) {
      // A worker that dies after the first request is replayed into a fresh
      // inline engine that has no simulation yet; rebuilding from the update
      // payload is what keeps that fallback from silently doing nothing.
      initialize({ ...request, type: 'initialize', reduceMotion });
      return;
    }

    stopFrames();
    revision = request.revision;
    reconcileLayoutNodes(state, request.nodes, request.links);
    reheatLayoutSimulation(state, GRAPH_LAYOUT_UPDATE_ALPHA);
    state.lastOutputTime = 0;

    if (reduceMotion) {
      tickLayoutSimulation(state, GRAPH_LAYOUT_SIMULATION_TICK_COUNT);
      state.settled = true;
      emitPositions(true);
      return;
    }

    tickLayoutSimulation(state, 1);
    emitPositions(false);
    scheduleFrame();
  };

  return {
    handle(request) {
      if (request.type === 'initialize') {
        initialize(request);
        return;
      }
      if (request.type === 'update') {
        update(request);
        return;
      }
      if (!state) return;

      revision = request.revision;
      if (request.type === 'pin') {
        pinLayoutNode(state, request.id, request.x, request.y);
        scheduleFrame();
        return;
      }
      releaseLayoutNode(state, request.id);
    },
    destroy() {
      stopFrames();
      state = null;
    },
  };
}
