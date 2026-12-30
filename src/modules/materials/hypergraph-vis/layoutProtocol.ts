/**
 * Wire protocol for the hypergraph layout engine. The same engine runs inside a
 * dedicated worker (`layoutEngine="worker"`) and, as a fallback, on the main
 * thread; this module is the only thing they share besides the engine itself.
 *
 * Ported from relationship-graph-react/src/layout-worker.ts:1-98. Every export
 * here is a plain type or a pure, DOM-free function.
 */

/** A node as the engine sees it: an id plus the position it starts from. */
export type GraphLayoutNodeInput = {
  id: string;
  x: number;
  y: number;
};

/** A spring between two nodes. An explicit `strength` overrides the degree-derived value. */
export type GraphLayoutLinkInput = {
  source: string;
  target: string;
  distance?: number;
  strength?: number;
};

/**
 * Every request carries a monotonic `revision`, so the canvas can drop frames
 * that belong to a layout state it has already replaced.
 */
export type GraphLayoutWorkerRequest =
  | {
      type: 'initialize';
      revision: number;
      nodes: GraphLayoutNodeInput[];
      links: GraphLayoutLinkInput[];
      reduceMotion: boolean;
    }
  | {
      type: 'update';
      revision: number;
      nodes: GraphLayoutNodeInput[];
      links: GraphLayoutLinkInput[];
    }
  | {
      type: 'pin';
      revision: number;
      id: string;
      x: number;
      y: number;
    }
  | {
      type: 'release';
      revision: number;
      id: string;
    };

export type GraphLayoutWorkerResponse = {
  type: 'positions';
  revision: number;
  positions: ArrayBuffer;
  settled: boolean;
};

export type ResolvedGraphLayoutLink = GraphLayoutLinkInput & { strength: number };

/**
 * Throttles position frames by graph complexity so a large graph keeps the
 * remaining frame budget for the simulation itself.
 * Ported from relationship-graph-react/src/layout-worker.ts:54-62.
 */
export function graphLayoutOutputInterval(nodeCount: number, linkCount: number) {
  const complexity = Math.max(0, nodeCount) + Math.max(0, linkCount);
  if (complexity >= 4_000) return 1_000 / 20;
  if (complexity >= 1_200) return 1_000 / 30;
  return 1_000 / 60;
}

/**
 * Derives link strength from the lower semantic degree of both ends, so hubs
 * pull less than leaves. An explicit `strength` wins and is excluded from the
 * degree tally.
 * Ported from relationship-graph-react/src/layout-worker.ts:64-98.
 */
export function resolveGraphLayoutLinks(
  links: readonly GraphLayoutLinkInput[],
): ResolvedGraphLayoutLink[] {
  const semanticDegrees = new Map<string, number>();
  for (const link of links) {
    if (link.strength !== undefined) continue;
    semanticDegrees.set(link.source, (semanticDegrees.get(link.source) ?? 0) + 1);
    semanticDegrees.set(link.target, (semanticDegrees.get(link.target) ?? 0) + 1);
  }

  return links.map((link) => ({
    ...link,
    strength:
      link.strength ??
      1 /
        Math.max(
          1,
          Math.min(semanticDegrees.get(link.source) ?? 1, semanticDegrees.get(link.target) ?? 1),
        ),
  }));
}
