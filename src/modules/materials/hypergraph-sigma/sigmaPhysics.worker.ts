import type {
  GraphLayoutWorkerRequest,
  GraphLayoutWorkerResponse,
} from '../hypergraph-vis/layoutProtocol';
import { createSigmaPhysicsEngine } from './sigmaPhysicsEngine';

type PhysicsWorkerScope = {
  onmessage: ((event: MessageEvent<GraphLayoutWorkerRequest>) => void) | null;
  postMessage(message: GraphLayoutWorkerResponse, transfer: Transferable[]): void;
};

const workerScope = globalThis as unknown as PhysicsWorkerScope;

const engine = createSigmaPhysicsEngine(({ revision, positions, settled }) => {
  const buffer = positions.buffer as ArrayBuffer;
  workerScope.postMessage({ type: 'positions', revision, positions: buffer, settled }, [buffer]);
});

workerScope.onmessage = (event: MessageEvent<GraphLayoutWorkerRequest>) => {
  engine.handle(event.data);
};
