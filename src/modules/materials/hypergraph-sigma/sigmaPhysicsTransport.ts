import type {
  GraphLayoutWorkerRequest,
  GraphLayoutWorkerResponse,
} from '../hypergraph-vis/layoutProtocol';
import type {
  GraphLayoutPositionsHandler,
  GraphLayoutTransport,
  GraphLayoutTransportMode,
} from '../hypergraph-vis/layoutTransport';
import { createSigmaPhysicsEngine } from './sigmaPhysicsEngine';

export function createSigmaPhysicsTransport(
  onPositions: GraphLayoutPositionsHandler,
  onFallback?: (mode: GraphLayoutTransportMode) => void,
): GraphLayoutTransport {
  let lastSimulationRequest: GraphLayoutWorkerRequest | null = null;
  let worker: Worker | null = null;
  let inlineEngine: ReturnType<typeof createSigmaPhysicsEngine> | null = null;

  const startInline = () => {
    if (inlineEngine) return;
    worker?.terminate();
    worker = null;
    inlineEngine = createSigmaPhysicsEngine(({ revision, positions, settled }) => {
      onPositions(revision, positions, settled);
    });
    onFallback?.('inline');
    if (lastSimulationRequest) inlineEngine.handle(lastSimulationRequest);
  };

  if (typeof Worker === 'function') {
    try {
      const candidate = new Worker(new URL('./sigmaPhysics.worker.js', import.meta.url), {
        name: 'materials-hypergraph sigma physics',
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
      else inlineEngine?.handle(request);
    },
    terminate() {
      worker?.terminate();
      worker = null;
      inlineEngine?.destroy();
      inlineEngine = null;
    },
    get mode() {
      return worker ? 'worker' : 'inline';
    },
  };
}
