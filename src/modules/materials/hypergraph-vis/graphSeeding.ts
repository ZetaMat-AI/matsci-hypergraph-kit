/**
 * Deterministic seeding shared by the vis-network canvas and the standalone
 * layout engine. Extracted from `MaterialsHypergraphVisCanvas.tsx` unchanged so
 * the worker layout can reuse the exact same start positions instead of keeping
 * a second copy of the hash. Everything here is pure and DOM-free.
 *
 * Ported from relationship-graph-react/src/layout.ts:30-98 and
 * relationship-graph-react/src/layout-worker.ts:104-135.
 */

export type GraphPosition = {
  x: number;
  y: number;
};

/**
 * One 60x60 cell per node, ported from relationship-graph-react/src/layout.ts:19.
 *
 * Measured against the layout engine, this seed envelope only affects how far
 * the simulation has to travel, not where it ends up: for the device sample the
 * nodes expand outward from a 116px seed radius to a 484px equilibrium one, and
 * the equilibrium spread ratio (maxRadius / medianRadius) stays near 1.5 whether
 * the seed is 30x30 or 60x60 per node. Shrinking the envelope therefore buys
 * nothing; the shape is decided by the forces.
 */
const INITIAL_AREA_PER_NODE = 60 * 60;

/** Offset from the neighbours' centroid for a newly mounted node. */
const NEW_NODE_SEED_OFFSET = 24;

/**
 * FNV-1a over the node id. The same id always seeds the same angle, so a graph
 * rebuilt without stored coordinates reproduces the previous layout instead of
 * re-randomising it. Ported from relationship-graph-react/src/layout.ts:30-37.
 */
export function hashGraphSeed(value: string) {
  let hash = 2166136261;
  for (const character of value) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Deterministic, stateless seed inside an area envelope of one 60x60 cell per
 * node. This replaces vis-network's `layout.randomSeed`, which re-randomised
 * the start of every run. O(1) per node, no RNG state.
 * Ported from relationship-graph-react/src/layout.ts:64-98.
 */
export function initialGraphPosition(nodeId: string, nodeCount: number): GraphPosition {
  const hash = hashGraphSeed(nodeId);
  const angle = ((hash & 0xffff) / 0x10000) * Math.PI * 2;
  const radialSample = (((hash >>> 16) & 0xffff) + 0.5) / 0x10000;
  const outerRadius = Math.sqrt((Math.max(1, nodeCount) * INITIAL_AREA_PER_NODE) / Math.PI);
  const radius = Math.sqrt(radialSample) * outerRadius;

  return {
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * radius,
  };
}

/**
 * Places a node that has no previous position next to the average position of
 * its neighbours, offset by its seed angle so siblings do not stack on the very
 * same spot. Falls back to the seed itself when no neighbour is mounted yet.
 * Ported from relationship-graph-react/src/layout-worker.ts:104-135.
 */
export function positionNewGraphNode(
  seedPosition: GraphPosition,
  neighbourPositions: readonly GraphPosition[],
): GraphPosition {
  if (neighbourPositions.length === 0) {
    return { x: seedPosition.x, y: seedPosition.y };
  }

  let totalX = 0;
  let totalY = 0;
  for (const position of neighbourPositions) {
    totalX += position.x;
    totalY += position.y;
  }

  const angle = Math.atan2(seedPosition.y, seedPosition.x);
  return {
    x: totalX / neighbourPositions.length + Math.cos(angle) * NEW_NODE_SEED_OFFSET,
    y: totalY / neighbourPositions.length + Math.sin(angle) * NEW_NODE_SEED_OFFSET,
  };
}
