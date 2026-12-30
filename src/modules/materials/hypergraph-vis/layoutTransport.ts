import { createGraphLayoutEngine } from './layoutEngine';
import type { GraphLayoutWorkerRequest, GraphLayoutWorkerResponse } from './layoutProtocol';

/** Receives one position snapshot from whichever layout runtime is active. */
export type GraphLayoutPositionsHandler = (
  revision: number,
  positions: Float32Array,
  settled: boolean,
) => void;

/** Which runtime is actually computing the coordinates. */
export type GraphLayoutTransportMode = 'worker' | 'inline';

export type GraphLayoutTransport = {
  post(request: GraphLayoutWorkerRequest): void;
  terminate(): void;
  /** "worker" until the worker reports an error, "inline" from then on. */
  readonly mode: GraphLayoutTransportMode;
};

/**
 * Runs the layout in a worker when the environment supports one, and falls back
 * to the same engine on the main thread when it does not. The fallback replays
 * the last *simulation* request, so callers only ever post requests.
 *
 * Ported from relationship-graph-react/src/layout-transport.ts:24-83; the
 * `onFallback` notification is the one addition, so the canvas can publish
 * `data-graph-layout-engine="inline"` instead of claiming a worker it lost.
 *
 * Replaying only `initialize`/`update` is what keeps the fallback alive. The
 * engine treats `pin`/`release` on an uninitialized simulation as a no-op
 * (`layoutEngine.handle` returns early without creating state), so replaying
 * whichever request happened to be last would leave the inline engine without a
 * simulation for as long as the canvas keeps posting drag traffic — the graph
 * would freeze permanently with `data-graph-layout="running"`. The canvas only
 * ever posts `pin`/`release` after an `initialize`/`update`, so the retained
 * request is always the one that can rebuild the state.
 */
export function createGraphLayoutTransport(
  onPositions: GraphLayoutPositionsHandler,
  onFallback?: (mode: GraphLayoutTransportMode) => void,
): GraphLayoutTransport {
  let lastSimulationRequest: GraphLayoutWorkerRequest | null = null;
  let worker: Worker | null = null;
  let engine: ReturnType<typeof createGraphLayoutEngine> | null = null;

  const startInline = () => {
    if (engine) return;
    worker?.terminate();
    worker = null;
    engine = createGraphLayoutEngine({
      emit({ revision, positions, settled }) {
        onPositions(revision, positions, settled);
      },
    });
    onFallback?.('inline');
    if (lastSimulationRequest) engine.handle(lastSimulationRequest);
  };

  if (typeof Worker === 'function') {
    try {
      const candidate = new Worker(new URL('./layout.worker.js', import.meta.url), {
        name: 'materials-hypergraph layout',
        type: 'module',
      });
      candidate.onmessage = (event: MessageEvent<GraphLayoutWorkerResponse>) => {
        if (event.data.type !== 'positions') return;
        onPositions(
          event.data.revision,
          new Float32Array(event.data.positions),
          event.data.settled,
        );
      };
      // A worker that cannot load reports through `error` instead of throwing.
      candidate.onerror = () => startInline();
      candidate.onmessageerror = () => startInline();
      worker = candidate;
    } catch {
      worker = null;
    }
  }
  if (!worker) startInline();

  return {
    post(request) {
      if (request.type === 'initialize' || request.type === 'update') {
        lastSimulationRequest = request;
      }
      if (worker) worker.postMessage(request);
      else engine?.handle(request);
    },
    terminate() {
      worker?.terminate();
      worker = null;
      engine?.destroy();
      engine = null;
    },
    get mode() {
      return worker ? 'worker' : 'inline';
    },
  };
}
