import { createGraphLayoutEngine } from './layoutEngine';
import type { GraphLayoutWorkerRequest, GraphLayoutWorkerResponse } from './layoutProtocol';

/**
 * Minimal view of the dedicated worker scope. Declaring it locally keeps the
 * library on the DOM lib (no `/// <reference lib="webworker" />`, which would
 * collide with `lib.dom` in this project's tsconfig).
 */
type LayoutWorkerScope = {
  onmessage: ((event: MessageEvent<GraphLayoutWorkerRequest>) => void) | null;
  postMessage(message: GraphLayoutWorkerResponse, transfer: Transferable[]): void;
};

const workerScope = globalThis as unknown as LayoutWorkerScope;

const engine = createGraphLayoutEngine({
  emit({ revision, positions, settled }) {
    // The frame is transferred, not copied: the engine allocates a new buffer on
    // every emission, so the worker never reads this one again.
    const buffer = positions.buffer as ArrayBuffer;
    workerScope.postMessage({ type: 'positions', revision, positions: buffer, settled }, [buffer]);
  },
});

workerScope.onmessage = (event: MessageEvent<GraphLayoutWorkerRequest>) => {
  engine.handle(event.data);
};
