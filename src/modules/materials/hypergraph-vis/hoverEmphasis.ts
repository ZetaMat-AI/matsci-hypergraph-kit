/**
 * Selection-driven neighbourhood emphasis for the vis hypergraph.
 *
 * vis-network's own selection marks the focused element and leaves the rest of
 * the graph at full strength; nothing is dimmed, so a one-hop highlight is
 * missing entirely. The helpers below are the pure half of the fix: a
 * depth-limited BFS over the adjacency index, the tier the BFS depth maps to, and
 * the opacity maths the canvas writes into the DataSets.
 *
 * Pure and DOM-free on purpose — the BFS, the tiers and the easing are
 * unit-testable without a canvas or a Network instance.
 */

/**
 * The reference renderer highlights the focused element and its direct
 * neighbours only (relationship-graph-react/src/canvas-renderer.ts:75).
 */
export const HOVER_NEIGHBOURHOOD_DEPTH = 1;

/**
 * Opacity of an element that is not related to the focused one. Low enough that
 * an unrelated element reads as texture rather than content: the whole point of
 * the focus is that the neighbourhood is the only thing asking to be read.
 *
 * The emphasis is opacity-only. Mixing colours towards the canvas background
 * would destroy the hue and with it the per-kind colour coding the graph is read
 * by, and it would need a separate tuned number per theme; scaling opacity keeps
 * the hue and works in both themes with one value.
 */
export const MUTED_NODE_OPACITY = 0.05;

/**
 * Edges go lower than nodes. There are usually far more of them and each one is a
 * long thin line, so at the node's floor a dimmed edge still draws a visible mesh
 * across the whole canvas.
 */
export const MUTED_EDGE_OPACITY = 0.03;

/** Opacity of a direct neighbour of the focused element. */
export const NEIGHBOUR_NODE_OPACITY = 0.55;

/**
 * How many times the emphasis is written while it settles.
 *
 * vis-network has no per-element draw hook — `nodeReducer` / `edgeReducer` are
 * sigma's API, not vis's, and vis 10.1.0 does not implement them (the only
 * `reducer` in its bundle is an ES5 polyfill). So an emphasis that changes over
 * time has to be written into the DataSets, and the only question is how often:
 * five writes spread over the transition, each a single `DataSet.update` covering
 * every affected element, instead of one full-graph update per animation frame.
 */
export const EMPHASIS_KEYFRAME_COUNT = 5;

/**
 * How present an element should be, in three explicit tiers rather than one ratio.
 *
 * A single "mute" scalar derived from an emphasis table cannot express this: the
 * reference table's neighbour weight (0.8) and its muted weight (0) both map to a
 * mute of 1 once normalised, which collapses the neighbour tier into the muted
 * one and makes a neighbour indistinguishable from an unrelated node. The canvas
 * needs them apart, because only the muted tier also loses its label.
 */
export type EmphasisTier = 'focus' | 'neighbour' | 'muted';

export function emphasisTierForDepth(depth: number | undefined): EmphasisTier {
  if (depth === 0) return 'focus';
  if (depth === 1) return 'neighbour';
  return 'muted';
}

/** Resting opacity of a tier for a node, once the transition has finished. */
export function emphasisTierOpacity(tier: EmphasisTier): number {
  if (tier === 'focus') return 1;
  return tier === 'neighbour' ? NEIGHBOUR_NODE_OPACITY : MUTED_NODE_OPACITY;
}

/** Resting opacity of a tier for an edge, which sits lower than a node. */
export function emphasisTierEdgeOpacity(tier: EmphasisTier): number {
  if (tier === 'focus') return 1;
  return tier === 'neighbour' ? NEIGHBOUR_NODE_OPACITY : MUTED_EDGE_OPACITY;
}

/**
 * Opacity for a tier part-way through the transition, interpolating from `1` to
 * the tier's resting value. `resting` is explicit so nodes and edges can use the
 * same function with their own floors.
 */
export function emphasisOpacity(
  tier: EmphasisTier,
  transition: number,
  resting: number = emphasisTierOpacity(tier),
): number {
  const clamped = Math.max(0, Math.min(1, transition));
  return 1 - clamped * (1 - resting);
}

/**
 * Emphasis is a 180ms cubic ease-out, the same duration the reference renderer
 * uses (relationship-graph-react/src/canvas-renderer.ts:52).
 */
export const HOVER_TRANSITION_MS = 180;

/**
 * Depth-limited BFS over an adjacency index, root included. The queue is a plain
 * array walked by a head index, and expansion stops at `maxDepth`, so a depth-1
 * call touches the root's neighbours and nothing beyond them. The returned depth
 * is what `emphasisTierForDepth` turns into a tier.
 *
 * Same shape as relationship-graph-react/src/canvas-renderer.ts:313-335.
 */
export function computeHoverDepths(
  adjacency: ReadonlyMap<string, readonly string[]>,
  rootId: string,
  maxDepth: number = HOVER_NEIGHBOURHOOD_DEPTH,
): Map<string, number> {
  const depths = new Map<string, number>();
  if (!adjacency.has(rootId)) return depths;

  const queue: string[] = [rootId];
  depths.set(rootId, 0);

  for (let head = 0; head < queue.length; head += 1) {
    const nodeId = queue[head];
    if (nodeId === undefined) continue;

    const depth = depths.get(nodeId) ?? 0;
    if (depth >= maxDepth) continue;

    for (const neighbourId of adjacency.get(nodeId) ?? []) {
      if (depths.has(neighbourId)) continue;
      depths.set(neighbourId, depth + 1);
      queue.push(neighbourId);
    }
  }

  return depths;
}

/** Cubic ease-out; the reference applies `1 - (1 - t) ** 3` (canvas-renderer.ts:772-798). */
export function easeOutCubic(progress: number): number {
  const clamped = Math.max(0, Math.min(1, progress));
  return 1 - (1 - clamped) ** 3;
}

/**
 * Advances a 0..1 transition toward `target` without ever overshooting.
 *
 * The step is computed from the *current* value, which is what makes the
 * transition interruptible: a new focus simply changes `target`, and the next
 * frame continues from wherever the value already is — no jump, and no need to
 * remember when the transition started.
 */
export function stepHoverTransition(
  current: number,
  target: number,
  elapsedMs: number,
  durationMs: number = HOVER_TRANSITION_MS,
): number {
  const from = Math.max(0, Math.min(1, current));
  const to = Math.max(0, Math.min(1, target));

  if (durationMs <= 0) return to;
  if (!(elapsedMs > 0)) return from;

  const step = elapsedMs / durationMs;
  return to > from ? Math.min(to, from + step) : Math.max(to, from - step);
}
