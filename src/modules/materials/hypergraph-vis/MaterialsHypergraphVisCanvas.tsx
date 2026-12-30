import { forwardRef, useEffect, useImperativeHandle, useRef, type CSSProperties } from 'react';
import { DataSet } from 'vis-data';
import { Network, type Edge, type FitOptions, type Node, type Options } from 'vis-network';

import {
  hashGraphSeed,
  initialGraphPosition,
  positionNewGraphNode,
  type GraphPosition,
} from './graphSeeding';
import {
  createGraphLayoutTransport,
  type GraphLayoutTransport,
  type GraphLayoutTransportMode,
} from './layoutTransport';
import type {
  GraphLayoutLinkInput,
  GraphLayoutNodeInput,
  GraphLayoutWorkerRequest,
} from './layoutProtocol';
import { HYPERGRAPH_LABEL_COLOR, parseHexColor, pickReadableHexColor } from './colorContrast';
import {
  computeHoverDepths,
  emphasisTierEdgeOpacity,
  emphasisTierForDepth,
  emphasisTierOpacity,
  type EmphasisTier,
} from './hoverEmphasis';
import {
  EDGE_LABEL_FONT_SIZE_PX,
  EDGE_LABEL_MAX_WIDTH_PX,
  NODE_LABEL_FONT_SIZE_PX,
  NODE_LABEL_MAX_WIDTH_PX,
  estimateGraphLabelWidth,
  fitGraphLabel,
  type GraphLabelMeasurer,
} from './labelFit';
import type {
  MaterialsHypergraphVisCanvasAction,
  MaterialsHypergraphVisCanvasHandle,
  MaterialsHypergraphVisCanvasProps,
  MaterialsHypergraphVisEdgeRecord,
  MaterialsHypergraphVisGraph,
  MaterialsHypergraphVisLayout,
  MaterialsHypergraphVisLayoutEngine,
  MaterialsHypergraphVisNodeRecord,
  MaterialsHypergraphVisTheme,
} from './types';

/**
 * Re-exported so the seeding helpers stay importable from this module exactly as
 * before they were extracted into `graphSeeding.ts`.
 */
export { hashGraphSeed, initialGraphPosition, positionNewGraphNode };
export type { GraphPosition };

type Runtime = {
  network: Network;
  nodes: DataSet<MaterialsHypergraphVisNodeRecord>;
  edges: DataSet<MaterialsHypergraphVisEdgeRecord>;
};

type SelectionState = {
  entityId: string | null;
  relationId: string | null;
};

type VisPointer = {
  DOM: { x: number; y: number };
};

/** Layout state published on the container for e2e and perf assertions. */
type LayoutStatus = 'running' | 'settled';

/**
 * Layout engine published on the container: `native` is vis-network's own
 * physics, `worker` the dedicated layout worker, `inline` the same engine
 * running on the main thread after the worker failed to load.
 */
type LayoutEngineStatus = 'native' | 'worker' | 'inline';

/**
 * Everything the worker layout needs while it owns the coordinates.
 * `nodeIds` mirrors the last request's node order, which is exactly the order the
 * position frames arrive in, and `pendingRevision` is what makes stale frames
 * droppable.
 */
type WorkerLayoutState = {
  transport: GraphLayoutTransport | null;
  nodeIds: string[];
  pendingRevision: number;
  /** The node under the pointer, if any: a frame must not fight an active drag. */
  draggedNodeId: string | null;
  mode: GraphLayoutTransportMode;
};

type InteractionOptions = {
  hover: boolean;
  navigationButtons: boolean;
  keyboard: boolean;
  multiselect: boolean;
  selectConnectedEdges: boolean;
  zoomView: boolean;
  zoomSpeed: number;
  dragView: boolean;
  dragNodes: boolean;
  hideEdgesOnDrag: boolean;
  hideEdgesOnZoom: boolean;
  hideNodesOnDrag: boolean;
};

/**
 * What a changed `graph` prop means for the layout. The decision is explicit so
 * that keeping settled coordinates can never switch the physics engine off as a
 * side effect (which is what the previous implementation did).
 */
export type MaterialsHypergraphVisLayoutAction = 'keep-positions' | 'relayout' | 'noop';

const SUPPORTED_NODE_SHAPES = new Set([
  'box',
  'diamond',
  'dot',
  'hexagon',
  'square',
  'star',
  'triangle',
]);

/**
 * vis-network redraws every edge and every arrow head each frame while the
 * pointer drags or the wheel zooms. The canvas guards both passes with
 * `hideEdgesOnDrag` / `hideEdgesOnZoom`, which default to `false`
 * (vis-network@10.1.0 `dist/vis-network.esm.js:30321`, guard at `:30485`), so
 * by default a large graph spends its frame budget on edges nobody can read at
 * that moment. The flags follow the graph size: below these sizes blanking the
 * edges reads as flicker rather than as a speed-up.
 */
const INTERACTION_DETAIL_NODE_THRESHOLD = 200;
const INTERACTION_DETAIL_EDGE_THRESHOLD = 400;

/* -------------------------------------------------------------------------- */
/* Hover emphasis                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Hover emphasis is suppressed while a camera gesture or a node drag is in
 * flight, and for this long afterwards, so a pan does not drag a spotlight
 * across the graph. The reference renderer clears its hovered node on camera
 * gesture start and re-acquires it on the next pointer move, which is what the
 * `pointermove` re-arm in the canvas does as well.
 */

/**
 * Node and edge label visibility, set explicitly because vis-network's
 * "should this label be drawn at all" test is driven by them and by nothing in
 * this file otherwise.
 *
 * `scaling.label.drawThreshold` is compared against the *rendered* font size
 * (`font.size * view.scale`): at `drawThreshold - 1` and below the label is not
 * drawn at all, between `drawThreshold - 1` and `drawThreshold` it fades in
 * linearly (vis-network.esm.js:20525 and :20650). `maxVisible` caps the
 * rendered font size, which is what keeps a zoomed-in label from growing
 * without bound (vis-network.esm.js:20529).
 *
 * This is deliberately *not* the reference renderer's "fade labels in between
 * zoom 0.35 and 0.65" rule (relationship-graph-react/src/canvas-renderer.ts:48-49):
 * that fades by zoom with no cap on the rendered size, and its numbers only
 * make sense for its own 12px font. Here the 14px node font stops being drawn
 * below ~0.36x and the 12px edge font below ~0.33x, which is where the glyphs
 * stop resolving into readable shapes.
 */
export const NODE_LABEL_DRAW_THRESHOLD = 6;
export const NODE_LABEL_MAX_VISIBLE = 30;
export const EDGE_LABEL_DRAW_THRESHOLD = 5;
export const EDGE_LABEL_MAX_VISIBLE = 24;

/**
 * Rendered node size band. vis-network derives a node's drawn size from its
 * `value` across the mounted range (`Node.setValueRange`, vis-network.esm.js:23094),
 * so the band — not the record's `size` — is what a viewer actually sees. The
 * default 10..30 is a 3x spread, which turns a graph without weights into a few
 * huge dots next to a field of specks; 16..28 keeps the hierarchy readable
 * without the extremes.
 */
const NODE_SIZE_SCALING_MIN = 16;
const NODE_SIZE_SCALING_MAX = 28;

/**
 * Edge line opacity per theme. Edges are structure, not content: they have to
 * sit above the WCAG 2.1 non-text floor (3:1 against the background) and below
 * the nodes, in *both* themes. The previous pair (light 0.78 / dark 0.92) was
 * not that: compositing the palettes over `--vis-bg` put the dark theme at
 * 7.19-8.52:1 and the light theme at 2.58-3.11:1, i.e. the dark theme's edges
 * were more than twice as loud as the light theme's. 0.92 / 0.55 lands both
 * themes in 3.15-4.04:1 and 3.17-3.58:1 respectively (see the README section).
 */
export const EDGE_COLOR_OPACITY: Record<MaterialsHypergraphVisTheme, number> = {
  light: 0.92,
  dark: 0.55,
};

/**
 * How far a curved edge bows away from the straight line between its ends.
 * vis-network's own default is 0.5; a lower value keeps the fan of edges meeting
 * at a hub readable without making the graph look inflated.
 */
export const EDGE_CURVE_ROUNDNESS = 0.32;

/** Shared font stack, so the label measurer measures the font vis draws with. */
const GRAPH_FONT_FACE = "ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

/* -------------------------------------------------------------------------- */
/* Label measurement                                                          */
/* -------------------------------------------------------------------------- */

const LABEL_WIDTH_CACHE_LIMIT = 512;
const labelWidthCache = new Map<string, number>();
let labelMeasureContext: CanvasRenderingContext2D | null | undefined;

/**
 * Lazily created 1x1 measuring context. `null` means "no DOM here" (SSR, a
 * detached document, a browser refusing a second 2D context); the estimator in
 * `labelFit.ts` takes over in that case, and the canvas still renders.
 */
function getLabelMeasureContext() {
  if (labelMeasureContext !== undefined) return labelMeasureContext;
  if (typeof document === 'undefined') {
    labelMeasureContext = null;
    return labelMeasureContext;
  }

  try {
    labelMeasureContext = document.createElement('canvas').getContext('2d');
  } catch {
    labelMeasureContext = null;
  }
  return labelMeasureContext;
}

/**
 * Measures a label once and remembers it. Truncation happens while node and
 * edge records are built, never per frame, and the cache keeps a re-render
 * (theme switch, data refresh) from re-measuring the same labels.
 */
function measureGraphLabelWidth(label: string, fontSizePx: number) {
  const cacheKey = `${fontSizePx}\u0000${label}`;
  const cached = labelWidthCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const context = getLabelMeasureContext();
  const width = context
    ? (() => {
        context.font = `${fontSizePx}px ${GRAPH_FONT_FACE}`;
        return context.measureText(label).width;
      })()
    : estimateGraphLabelWidth(label, fontSizePx);

  if (labelWidthCache.size >= LABEL_WIDTH_CACHE_LIMIT) labelWidthCache.clear();
  labelWidthCache.set(cacheKey, width);
  return width;
}

const nodeLabelMeasurer: GraphLabelMeasurer = (label) =>
  measureGraphLabelWidth(label, NODE_LABEL_FONT_SIZE_PX);
const edgeLabelMeasurer: GraphLabelMeasurer = (label) =>
  measureGraphLabelWidth(label, EDGE_LABEL_FONT_SIZE_PX);

/**
 * vis-network has no ellipsis truncation (only `LabelSplitter`, which breaks on
 * spaces and grows an internally drawn shape instead), so long labels are cut
 * down when the render records are built. The full text stays in `title`.
 */
export function fitNodeRecordLabel(label: string) {
  return fitGraphLabel(label, NODE_LABEL_MAX_WIDTH_PX, nodeLabelMeasurer);
}

export function fitEdgeRecordLabel(label: string) {
  return fitGraphLabel(label, EDGE_LABEL_MAX_WIDTH_PX, edgeLabelMeasurer);
}

/**
 * What the pointer should look like over the canvas.
 *
 * `grab` is reserved for a node, because that is the only element with a drag
 * gesture of its own; `pointer` marks an edge, which is still a click target;
 * everything else pans, which has no cursor convention of its own. While a drag
 * is in flight the whole canvas shows `grabbing` rather than only the element
 * under the pointer, since the pointer is very often no longer over the node it
 * is dragging.
 *
 * `canDragNodes` is separate so the cursor does not promise a gesture the graph
 * has been configured not to accept. Pure, so it is testable without a canvas.
 */
export function cursorForInteraction(
  hovered: 'node' | 'edge' | null,
  dragging: boolean,
  canDragNodes: boolean,
): string {
  if (dragging) return 'grabbing';
  if (hovered === 'node') return canDragNodes ? 'grab' : 'pointer';
  if (hovered === 'edge') return 'pointer';
  return 'default';
}

/* -------------------------------------------------------------------------- */
/* Camera and fit bounds                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Whole-graph fit bounds. `network.fit()` defaults to `maxZoomLevel: 1`
 * (`normalizeFitOptions`, vis-network.esm.js:31243), so a fit only zooms in
 * past 1x when the bounds are passed explicitly. The values mirror the
 * reference renderer's scaleExtent
 * (relationship-graph-react/src/canvas-renderer.ts:46-47).
 */
export const NETWORK_FIT_MIN_ZOOM = 1 / 128;
export const NETWORK_FIT_MAX_ZOOM = 8;

/** Zoom-button bounds. These were inline magic numbers inside `zoomNetwork`. */
export const NETWORK_INTERACTION_MIN_ZOOM = 0.08;
export const NETWORK_INTERACTION_MAX_ZOOM = 8;

/**
 * Wheel distances for the exponential zoom mapping, in wheel-delta units. A
 * pinch gets the shorter distance so the same physical gesture produces a larger
 * step; both mirror the reference renderer
 * (relationship-graph-react/src/canvas-renderer.ts:59-60, `:1196-1201`).
 */
export const WHEEL_PINCH_ZOOM_DISTANCE = 48;
export const WHEEL_MOUSE_ZOOM_DISTANCE = 120;

/**
 * Where to point the camera so the graph point under the pointer stays under it.
 *
 * vis-network's camera is `(P, s)`: `s` is the scale and `P` is the graph point at
 * the centre of the element, which is exactly what `network.getViewPosition()`
 * and `network.getScale()` report. Its forward transform is therefore
 *
 *   canvasToDOM(c) = (c - P) * s + size / 2
 *
 * (derived from `dom = canvas * scale + translation`, `dist:31171-31185`, and
 * `translation = size / 2 - P * scale`, which is what `moveTo({ position })`
 * establishes, `dist:28569+`).
 *
 * Requiring the canvas point under the pointer to map back to the same pixel
 * after the scale change gives
 *
 *   P' = P + (pointer - size / 2) * (s' - s) / (s * s')
 *
 * which is `P` when the scale is unchanged — the camera must not move at all in
 * that case. Anchoring on anything else (for example treating the pointer's
 * offset from the middle of the element as if it were expressed in graph
 * coordinates) only happens to be right when the graph is centred, and drifts
 * otherwise.
 *
 * The clamp mirrors vis-network's own `zoom()` bounds (`dist:32576-32600`), which
 * are wider than the button bounds and exist to stop the transform from
 * collapsing on extreme input.
 *
 * Pure and DOM-free so it can be unit-tested without a canvas.
 */
export function computeZoomAnchor(
  pointer: { x: number; y: number },
  viewportSize: { width: number; height: number },
  viewPosition: { x: number; y: number },
  currentScale: number,
  nextScale: number,
): { position: { x: number; y: number }; scale: number } | null {
  if (!Number.isFinite(pointer.x) || !Number.isFinite(pointer.y)) return null;
  if (!Number.isFinite(viewPosition.x) || !Number.isFinite(viewPosition.y)) return null;
  if (!Number.isFinite(currentScale) || currentScale <= 0) return null;
  if (!Number.isFinite(nextScale) || nextScale <= 0) return null;
  if (viewportSize.width <= 0 || viewportSize.height <= 0) return null;

  const scale = clampNetworkZoom(nextScale);
  const spread = (scale - currentScale) / (currentScale * scale);

  return {
    scale,
    position: {
      x: viewPosition.x + (pointer.x - viewportSize.width / 2) * spread,
      y: viewPosition.y + (pointer.y - viewportSize.height / 2) * spread,
    },
  };
}

/**
 * Fitting a single node would otherwise zoom in until that node fills the
 * container. The old code inherited vis-network's implicit 1x cap for those
 * fits; keep that cap explicitly so a focused node stays readable in context.
 */
export const NETWORK_SELECTION_FIT_MAX_ZOOM = 1;

/**
 * Cap for the *automatic* fits: the one after the first paint and the one after
 * the layout settles. They must not differ from what the old implicit cap did,
 * or a small graph would be blown up until a handful of nodes fill the
 * container and the labels read as oversized. An explicit `fitView()` or a
 * layout switch is a deliberate command and still uses
 * `NETWORK_FIT_MAX_ZOOM`.
 */
export const NETWORK_AUTO_FIT_MAX_ZOOM = 1;

/** Container dataset attribute holding the layout status. */
const LAYOUT_STATUS_DATASET_KEY = 'graphLayout';

/** Container dataset attribute holding the active layout engine. */
const LAYOUT_ENGINE_DATASET_KEY = 'graphLayoutEngine';

const FIT_ANIMATION: NonNullable<FitOptions['animation']> = {
  duration: 240,
  easingFunction: 'easeInOutQuad',
};

const ZOOM_ANIMATION: NonNullable<FitOptions['animation']> = {
  duration: 180,
  easingFunction: 'easeInOutQuad',
};

/* -------------------------------------------------------------------------- */
/* Camera and fit bounds                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Bounds every `fit()` call has to pass explicitly: vis-network silently caps
 * fits at 1x otherwise. `maxZoomLevel` is overridable for selection fits.
 */
export function getNetworkFitOptions(maxZoomLevel: number = NETWORK_FIT_MAX_ZOOM) {
  return {
    minZoomLevel: NETWORK_FIT_MIN_ZOOM,
    maxZoomLevel,
  };
}

/** Clamps the zoom buttons to the interaction extent shared with the fit bounds. */
export function clampNetworkZoom(scale: number) {
  return Math.max(NETWORK_INTERACTION_MIN_ZOOM, Math.min(NETWORK_INTERACTION_MAX_ZOOM, scale));
}

function fitNetwork(network: Network, options: FitOptions = {}) {
  network.fit({ ...getNetworkFitOptions(), ...options });
}

function focusNetworkNode(network: Network, nodeId: string) {
  network.selectNodes([nodeId]);
  fitNetwork(network, {
    nodes: [nodeId],
    animation: FIT_ANIMATION,
    maxZoomLevel: NETWORK_SELECTION_FIT_MAX_ZOOM,
  });
}

/* -------------------------------------------------------------------------- */
/* Graph comparison                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Node ids compare as sets: duplicate ids collapse the way DataSet keys do, so
 * a graph cannot look "unchanged" just because its array length still matches.
 */
export function haveSameNodeIdSets(
  previousGraph: MaterialsHypergraphVisGraph,
  nextGraph: MaterialsHypergraphVisGraph,
) {
  const previousNodeIds = new Set(previousGraph.nodes.map((node) => node.id));
  const nextNodeIds = new Set(nextGraph.nodes.map((node) => node.id));

  if (previousNodeIds.size !== nextNodeIds.size) return false;

  for (const nodeId of nextNodeIds) {
    if (!previousNodeIds.has(nodeId)) return false;
  }
  return true;
}

function edgeEndpointKey(edge: MaterialsHypergraphVisEdgeRecord) {
  return edge.from <= edge.to ? `${edge.from}\u0000${edge.to}` : `${edge.to}\u0000${edge.from}`;
}

function countEdgeEndpoints(edges: readonly MaterialsHypergraphVisEdgeRecord[]) {
  const counts = new Map<string, number>();
  for (const edge of edges) {
    const key = edgeEndpointKey(edge);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/**
 * Set-semantics topology comparison: node ids compare as sets and edge
 * endpoints as an order-insensitive multiset. The previous implementation
 * compared array lengths plus Set membership plus an id-keyed endpoint map,
 * which missed duplicate ids and duplicated endpoints.
 */
export function hasSameGraphTopology(
  previousGraph: MaterialsHypergraphVisGraph,
  nextGraph: MaterialsHypergraphVisGraph,
) {
  if (!haveSameNodeIdSets(previousGraph, nextGraph)) return false;

  const previousEndpoints = countEdgeEndpoints(previousGraph.edges);
  const nextEndpoints = countEdgeEndpoints(nextGraph.edges);
  if (previousEndpoints.size !== nextEndpoints.size) return false;

  for (const [key, count] of nextEndpoints) {
    if (previousEndpoints.get(key) !== count) return false;
  }
  return true;
}

/**
 * Decides what a graph change means for the layout, independently of the
 * physics engine. The previous code derived both from `hasSameGraphTopology`
 * and called `setOptions({ physics: false })` whenever the topology matched,
 * which permanently froze the simulation after any prop-level graph rebuild
 * (a theme switch alone was enough) with no path back to a running engine.
 */
export function decideLayoutAction(
  previousGraph: MaterialsHypergraphVisGraph,
  nextGraph: MaterialsHypergraphVisGraph,
  layout: MaterialsHypergraphVisLayout,
): MaterialsHypergraphVisLayoutAction {
  if (previousGraph === nextGraph) return 'noop';

  if (layout === 'hierarchical') {
    // The hierarchy grid is derived from the graph itself, so it has to be
    // rebuilt whenever nodes or edges appear or disappear.
    return hasSameGraphTopology(previousGraph, nextGraph) ? 'keep-positions' : 'relayout';
  }

  // Force layout: settled coordinates stay valid as long as every mounted node
  // is still there. New nodes are seeded next to their neighbours, and only
  // then does the engine actually have to run again.
  return haveSameNodeIdSets(previousGraph, nextGraph) ? 'keep-positions' : 'relayout';
}

const graphSignatureCache = new WeakMap<MaterialsHypergraphVisGraph, string>();

function mixHashString(seed: number, text: string): number {
  let h = seed ^ 0x9e3779b9;
  for (let index = 0; index < text.length; index += 1) {
    h ^= text.charCodeAt(index);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mixHashNumber(seed: number, value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return Math.imul(seed ^ 0x7f4a7c15, 0x01000193) >>> 0;
  }
  const quantised = Math.round(value * 1024) | 0;
  let h = seed ^ quantised;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  return h >>> 0;
}

function mixShapeDashes(seed: number, dashes: boolean | number[] | undefined): number {
  if (dashes === undefined) return mixHashNumber(seed, undefined);
  if (typeof dashes === 'boolean') return mixHashNumber(seed, dashes ? 1 : 0);
  let h = mixHashNumber(seed, dashes.length);
  for (const segment of dashes) {
    h = mixHashNumber(h, segment);
  }
  return h;
}

/**
 * Order-independent, zero-allocation structural signature used to distinguish
 * "the data changed" from "only the theme changed".
 *
 * Previously this mapped every node and edge into temporary arrays, sorted them
 * via per-comparison `.join("\u0000")`, and retained a multi-megabyte
 * `JSON.stringify` payload on 5k-node graphs. Commutative dual-hash accumulation
 * keeps the exact multiset order-invariance in O(V + E) time and O(1) memory.
 */
export function buildGraphSignature(graph: MaterialsHypergraphVisGraph) {
  const cached = graphSignatureCache.get(graph);
  if (cached !== undefined) return cached;

  let nodeSumA = 0;
  let nodeSumB = 0;
  let nodeXor = 0;

  for (const node of graph.nodes) {
    let h1 = 0x811c9dc5;
    h1 = mixHashString(h1, node.id);
    h1 = mixHashString(h1, node.graphRole);
    h1 = mixHashString(h1, node.rawId);
    h1 = mixHashString(h1, node.kind);
    h1 = mixHashString(h1, node.label);
    h1 = mixHashString(h1, node.title ?? '');
    h1 = mixHashString(h1, node.shape ?? '');
    h1 = mixHashNumber(h1, node.size);
    h1 = mixHashNumber(h1, node.value);
    h1 = mixHashNumber(h1, node.borderWidth);
    h1 = mixHashNumber(h1, node.borderWidthSelected);
    h1 = mixShapeDashes(h1, node.shapeProperties?.borderDashes);

    const h2 = Math.imul(h1 ^ (h1 >>> 13), 0xc2b2ae35) >>> 0;
    nodeSumA = (nodeSumA + h1) >>> 0;
    nodeSumB = (nodeSumB + h2) >>> 0;
    nodeXor = (nodeXor ^ h2) >>> 0;
  }

  let edgeSumA = 0;
  let edgeSumB = 0;
  let edgeXor = 0;

  for (const edge of graph.edges) {
    let h1 = 0x811c9dc5;
    h1 = mixHashString(h1, edge.id);
    h1 = mixHashString(h1, edge.from);
    h1 = mixHashString(h1, edge.to);
    h1 = mixHashString(h1, edge.relationId);
    h1 = mixHashString(h1, edge.entityId);
    h1 = mixHashString(h1, edge.label ?? '');
    h1 = mixHashString(h1, edge.title ?? '');
    h1 = mixHashNumber(h1, edge.width);

    const h2 = Math.imul(h1 ^ (h1 >>> 15), 0x27d4eb2f) >>> 0;
    edgeSumA = (edgeSumA + h1) >>> 0;
    edgeSumB = (edgeSumB + h2) >>> 0;
    edgeXor = (edgeXor ^ h2) >>> 0;
  }

  const signature = [
    graph.nodes.length,
    graph.edges.length,
    nodeSumA.toString(16),
    nodeSumB.toString(16),
    nodeXor.toString(16),
    edgeSumA.toString(16),
    edgeSumB.toString(16),
    edgeXor.toString(16),
  ].join(':');

  graphSignatureCache.set(graph, signature);
  return signature;
}

/**
 * Resolves a prop-driven focus request against a graph. Resolving through the
 * graph (instead of the effect closure) is what lets the focus effect drop
 * `graph` from its dependency list.
 */
export function resolveFocusNodeId(
  graph: MaterialsHypergraphVisGraph | null,
  focusEntityId: string | null,
  focusRelationId: string | null,
) {
  if (!graph) return null;

  if (focusRelationId) {
    const relationNodeId = `rel:${focusRelationId}`;
    return graph.nodes.some((node) => node.id === relationNodeId) ? relationNodeId : null;
  }

  if (focusEntityId) {
    return graph.nodes.some((node) => node.id === focusEntityId && node.graphRole === 'entity')
      ? focusEntityId
      : null;
  }

  return null;
}

/* -------------------------------------------------------------------------- */
/* Options                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Interaction options, including the draw throttles.
 *
 * `hideEdgesOnDrag` and `hideNodesOnDrag` both stay off, for the same reason and
 * a different one:
 *
 * - `hideNodesOnDrag`: vis-network emits `dragStart` for plain view panning as
 *   well (`onDragStart` fallback branch, vis-network.esm.js:32433) and the canvas
 *   then skips `_drawNodes` entirely (guard at `:30489`), so panning would blank
 *   the whole graph.
 * - `hideEdgesOnDrag`: dragging a *node* also puts the canvas in its `dragging`
 *   state, so this hid every edge for the whole gesture. Edges are what show how
 *   the dragged node is attached, which is the moment they matter most; the
 *   saving was not worth that.
 *
 * `hideEdgesOnZoom` is still throttled by size, because a wheel gesture says
 * nothing about topology and the edge pass is what dominates a large graph.
 */
export function getInteractionOptions(nodeCount: number, edgeCount: number): InteractionOptions {
  const throttleEdgeZoom =
    nodeCount > INTERACTION_DETAIL_NODE_THRESHOLD || edgeCount > INTERACTION_DETAIL_EDGE_THRESHOLD;

  return {
    hover: true,
    navigationButtons: false,
    keyboard: false,
    multiselect: false,
    selectConnectedEdges: true,
    // Wheel zoom is handled by this component instead: see
    // `handleContainerWheel`. vis-network's own handler would be a second step on
    // the same event, and it only reacts to the sign of `deltaY`.
    zoomView: false,
    zoomSpeed: 1,
    dragView: true,
    dragNodes: true,
    hideEdgesOnDrag: false,
    hideEdgesOnZoom: throttleEdgeZoom,
    hideNodesOnDrag: false,
  };
}

function getStabilizationIterations(nodeCount: number) {
  if (nodeCount <= 60) return 120;
  if (nodeCount <= 180) return 180;
  if (nodeCount <= 320) return 220;
  return 240;
}

function getPhysicsTimestep(nodeCount: number) {
  if (nodeCount > 420) return 0.42;
  if (nodeCount > 260) return 0.46;
  return 0.5;
}

function buildEdgeArrowOptions(
  edgeCount: number,
  showEdgeArrows: boolean,
): Pick<Edge, 'arrows' | 'arrowStrikethrough'> {
  return {
    arrows: showEdgeArrows
      ? {
          middle: {
            enabled: true,
            type: 'arrow',
            scaleFactor: edgeCount > 520 ? 0.42 : 0.55,
          },
          to: {
            enabled: false,
          },
        }
      : {
          middle: {
            enabled: false,
          },
          to: {
            enabled: false,
          },
        },
    arrowStrikethrough: true,
  };
}

function buildLayoutOptions(
  layout: MaterialsHypergraphVisLayout,
  nodeCount: number,
  layoutEngine: MaterialsHypergraphVisLayoutEngine,
): Pick<Options, 'layout' | 'physics'> {
  if (layout === 'hierarchical') {
    return {
      layout: {
        improvedLayout: false,
        hierarchical: false,
      },
      physics: false,
    };
  }

  if (layoutEngine === 'worker') {
    // The dedicated layout worker owns every coordinate in this mode. vis-network
    // physics is switched off so the two engines never write the same nodes, and
    // the layout block stays byte-identical to the native path below so the
    // Kamada-Kawai pass stays out of play.
    return {
      layout: {
        improvedLayout: false,
        hierarchical: false,
      },
      physics: false,
    };
  }

  return {
    layout: {
      // Disabled on purpose: every node is mounted with a determined position
      // (see initialGraphPosition), which already puts vis-network's layout
      // passes — including the Kamada-Kawai `improvedLayout` pass, gated on
      // fewer than half of the nodes having predefined positions — out of play.
      // The hash seed replaced the `randomSeed: 7` workaround.
      improvedLayout: false,
      hierarchical: false,
    },
    physics: {
      enabled: true,
      solver: 'forceAtlas2Based',
      stabilization: {
        enabled: true,
        iterations: getStabilizationIterations(nodeCount),
        updateInterval: 25,
        // `_finalizeStabilization` emits a bare `fit` event when stabilization
        // ends (vis-network.esm.js:28644). That fit would use the implicit
        // `maxZoomLevel: 1` and ignore camera ownership, so this component
        // performs the post-stabilization fit itself (see the
        // `stabilizationIterationsDone` handler).
        fit: false,
      },
      forceAtlas2Based: {
        gravitationalConstant: -58,
        centralGravity: 0.01,
        springLength: nodeCount > 360 ? 148 : 168,
        springConstant: nodeCount > 360 ? 0.048 : 0.06,
        damping: nodeCount > 360 ? 0.66 : 0.58,
        avoidOverlap: nodeCount > 360 ? 0.26 : 0.4,
      },
      minVelocity: 0.75,
      maxVelocity: 30,
      timestep: getPhysicsTimestep(nodeCount),
    },
  };
}

/**
 * Exported for the same reason `getInteractionOptions` is: it is the shipped
 * option object, so a check can assert on what vis-network is actually
 * configured with instead of on a copy of the numbers.
 */
export function getNodeOptions(theme: MaterialsHypergraphVisTheme): Node {
  const dark = theme === 'dark';
  const labelColor = dark ? '#F8FAFC' : '#0F172A';

  return {
    shape: 'dot',
    // Node-level `borderWidth` / `borderWidthSelected` / four-state `color`
    // objects live on the records (see `utils.ts`). `chosen` is deliberately
    // left at vis-network's default: `chosen.node` *replaces* the built-in
    // selected/hover substitution in `getFormattingValues` rather than adding
    // to it (vis-network.esm.js:22855-22895), so overriding it would silently
    // drop the per-node hover/highlight colours.
    borderWidth: 1.2,
    borderWidthSelected: 1.8,
    scaling: {
      min: NODE_SIZE_SCALING_MIN,
      max: NODE_SIZE_SCALING_MAX,
      label: {
        // Node labels are *not* value-scaled (that would make a hub's label
        // bigger than its neighbours'), but the visibility thresholds below
        // are read from this block either way.
        enabled: false,
        maxVisible: NODE_LABEL_MAX_VISIBLE,
        drawThreshold: NODE_LABEL_DRAW_THRESHOLD,
      },
    },
    font: {
      color: labelColor,
      face: GRAPH_FONT_FACE,
      size: NODE_LABEL_FONT_SIZE_PX,
      // vis-network defaults to a 2px `#ffffff` stroke, which in the dark theme
      // draws a white halo around already near-white glyphs and blurs them.
      strokeWidth: 0,
      bold: {
        color: labelColor,
        face: GRAPH_FONT_FACE,
        size: NODE_LABEL_FONT_SIZE_PX,
        mod: '600',
      },
    },
    shadow: false,
  };
}

export function getEdgeOptions(
  theme: MaterialsHypergraphVisTheme,
  edgeCount: number,
  showEdgeArrows: boolean,
): Edge {
  const dark = theme === 'dark';

  return {
    ...buildEdgeArrowOptions(edgeCount, showEdgeArrows),
    smooth: {
      // Curved edges are always on. They were previously switched off past
      // `shouldUseSmoothEdges`'s threshold on the theory that curves read as mush
      // on a big graph, but the curves are what separate the edges meeting at a
      // hub — with them off, a bushy graph collapses into a fan of straight lines
      // through the same centre. The cost is that vis-network draws each curved
      // edge as a quadratic segment instead of a line.
      enabled: true,
      type: 'continuous',
      roundness: EDGE_CURVE_ROUNDNESS,
    },
    color: {
      inherit: false,
      opacity: EDGE_COLOR_OPACITY[theme],
    },
    font: {
      color: dark ? '#E5EDF8' : '#334155',
      face: GRAPH_FONT_FACE,
      size: EDGE_LABEL_FONT_SIZE_PX,
      strokeWidth: 0,
      align: 'top',
      vadjust: -2,
    },
    scaling: {
      label: {
        // Edge records carry no `value`, so vis-network keeps the per-record
        // width and font size (`Edge.setValueRange`, vis-network.esm.js:26144)
        // and this block only drives label visibility.
        maxVisible: EDGE_LABEL_MAX_VISIBLE,
        drawThreshold: EDGE_LABEL_DRAW_THRESHOLD,
      },
    },
    // Per-record widths come from the relation weight (`utils.ts`), so `width`
    // is only the fallback; `hoverWidth` / `selectionWidth` are the *additive*
    // bumps vis-network applies when the edge is hovered or selected
    // (`Edge._setInteractionWidths`).
    width: dark ? 1.9 : 1.5,
    selectionWidth: dark ? 2.8 : 2.3,
    hoverWidth: dark ? 0.9 : 0.5,
  };
}

/**
 * The theme- and arrow-only slice of the option tree. Theme changes go through
 * this instead of a full `buildOptions` rebuild: nothing here touches the
 * layout, the physics engine or the camera.
 */
function buildPresentationOptions(
  theme: MaterialsHypergraphVisTheme,
  edgeCount: number,
  showEdgeArrows: boolean,
): Pick<Options, 'nodes' | 'edges'> {
  return {
    nodes: getNodeOptions(theme),
    edges: getEdgeOptions(theme, edgeCount, showEdgeArrows),
  };
}

function buildOptions(
  theme: MaterialsHypergraphVisTheme,
  nodeCount: number,
  edgeCount: number,
  layout: MaterialsHypergraphVisLayout,
  showEdgeArrows: boolean,
  layoutEngine: MaterialsHypergraphVisLayoutEngine,
): Options {
  const layoutOptions = buildLayoutOptions(layout, nodeCount, layoutEngine);
  const physics =
    layout === 'forceAtlas2' && typeof layoutOptions.physics === 'object'
      ? {
          ...layoutOptions.physics,
          stabilization: {
            enabled: true,
            iterations: getStabilizationIterations(nodeCount),
            updateInterval: 25,
            fit: false,
          },
        }
      : layoutOptions.physics;

  return {
    autoResize: true,
    layout: layoutOptions.layout,
    interaction: getInteractionOptions(nodeCount, edgeCount),
    ...buildPresentationOptions(theme, edgeCount, showEdgeArrows),
    physics,
  };
}

/* -------------------------------------------------------------------------- */
/* Node and edge records                                                      */
/* -------------------------------------------------------------------------- */

function getRelationOrder(graph: MaterialsHypergraphVisGraph) {
  const relationDegree = new Map<string, number>();

  for (const edge of graph.edges) {
    relationDegree.set(edge.from, (relationDegree.get(edge.from) ?? 0) + 1);
  }

  return graph.nodes
    .filter((node) => node.graphRole === 'relation')
    .sort((first, second) => {
      const degreeDelta =
        (relationDegree.get(second.id) ?? 0) - (relationDegree.get(first.id) ?? 0);
      return degreeDelta || first.label.localeCompare(second.label);
    });
}

function getEntityOrder(graph: MaterialsHypergraphVisGraph) {
  const entityDegree = new Map<string, number>();

  for (const edge of graph.edges) {
    entityDegree.set(edge.to, (entityDegree.get(edge.to) ?? 0) + 1);
  }

  return graph.nodes
    .filter((node) => node.graphRole === 'entity')
    .sort((first, second) => {
      const rootDelta =
        Number(second.id === graph.rootEntityId) - Number(first.id === graph.rootEntityId);
      const degreeDelta = (entityDegree.get(second.id) ?? 0) - (entityDegree.get(first.id) ?? 0);
      return rootDelta || degreeDelta || first.label.localeCompare(second.label);
    });
}

function getHierarchicalGridPosition(
  index: number,
  total: number,
  row: number,
  columnGap: number,
  rowGap: number,
) {
  const columns = Math.max(1, Math.ceil(Math.sqrt(total)));
  const rowIndex = Math.floor(index / columns);
  const columnIndex = index % columns;
  const rowCount = Math.max(1, Math.ceil(total / columns));
  const itemsInRow = rowIndex === rowCount - 1 ? total - rowIndex * columns : columns;
  const centeredColumnIndex = columnIndex - (itemsInRow - 1) / 2;

  return {
    x: centeredColumnIndex * columnGap,
    y: row * rowGap + (rowIndex - (rowCount - 1) / 2) * 96,
  };
}

function buildHierarchicalNodes(graph: MaterialsHypergraphVisGraph) {
  const relationNodes = getRelationOrder(graph);
  const entityNodes = getEntityOrder(graph);
  const topEntities = entityNodes.filter((node) => node.id === graph.rootEntityId);
  const bottomEntities = entityNodes.filter((node) => node.id !== graph.rootEntityId);
  const nextNodes = new Map<string, MaterialsHypergraphVisNodeRecord>();

  topEntities.forEach((node, index) => {
    nextNodes.set(node.id, {
      ...node,
      ...getHierarchicalGridPosition(index, topEntities.length, -1, 260, 240),
      fixed: { x: true, y: true },
      level: 0,
      physics: false,
    });
  });

  relationNodes.forEach((node, index) => {
    nextNodes.set(node.id, {
      ...node,
      ...getHierarchicalGridPosition(
        index,
        relationNodes.length,
        topEntities.length > 0 ? 0 : -0.5,
        280,
        260,
      ),
      fixed: { x: true, y: true },
      level: topEntities.length > 0 ? 1 : 0,
      physics: false,
    });
  });

  bottomEntities.forEach((node, index) => {
    nextNodes.set(node.id, {
      ...node,
      ...getHierarchicalGridPosition(index, bottomEntities.length, 1, 220, 260),
      fixed: { x: true, y: true },
      level: topEntities.length > 0 ? 2 : 1,
      physics: false,
    });
  });

  return graph.nodes.map((node) => nextNodes.get(node.id) ?? node);
}

function resolveNodeShape(node: MaterialsHypergraphVisNodeRecord) {
  if (node.shape && SUPPORTED_NODE_SHAPES.has(node.shape)) return node.shape;

  if (node.graphRole === 'relation') {
    return node.kind === 'layer' ? 'box' : 'square';
  }

  switch (node.kind) {
    case 'architecture':
      return 'diamond';
    case 'layer':
      return 'box';
    case 'method':
      return 'triangle';
    case 'performance':
      return 'star';
    default:
      return 'dot';
  }
}

/**
 * Shapes that draw their label *inside* the shape. vis-network's `Box`,
 * `Circle`, `Ellipse`, `Database` and `Text` shapes size themselves to the
 * label (`getDimensionsFromLabel`, vis-network.esm.js:21225); every other shape
 * draws its label below itself (`ShapeBase._drawShape` returns a
 * `drawExternalLabel` callback, vis-network.esm.js:21786-21795).
 */
const LABEL_INSIDE_SHAPES = new Set(['box', 'circle', 'ellipse', 'database', 'text']);

function resolveNodeFill(node: MaterialsHypergraphVisNodeRecord) {
  const color = node.color;
  if (typeof color === 'string') return color;
  if (color && typeof color.background === 'string') return color.background;
  return null;
}

/**
 * Font override for the nodes whose label is drawn on top of their own fill.
 *
 * The theme label colour is only guaranteed to contrast with the *canvas*
 * (`--vis-text` on `--vis-bg`); on a fill it is a guess, and the palette has
 * entries where the guess is wrong — `#FDE047` (a `layer` relation, which is a
 * `box`) used to carry the dark theme's `#F8FAFC` label at 1.2:1. `pickReadableHexColor`
 * runs the WCAG ratio against the actual fill instead and the record carries
 * the winning colour, so the label is decided per node rather than per theme.
 */
function resolveNodeFont(
  node: MaterialsHypergraphVisNodeRecord,
  shape: string,
  theme: MaterialsHypergraphVisTheme,
): Node['font'] | undefined {
  if (!LABEL_INSIDE_SHAPES.has(shape)) return undefined;

  const fill = resolveNodeFill(node);
  if (!fill || !parseHexColor(fill)) return undefined;

  const color = pickReadableHexColor(
    fill,
    HYPERGRAPH_LABEL_COLOR.dark,
    HYPERGRAPH_LABEL_COLOR.light,
  );
  // Nothing to override when the theme colour already is the readable one.
  if (color === HYPERGRAPH_LABEL_COLOR[theme]) return undefined;

  return {
    color,
    face: GRAPH_FONT_FACE,
    size: NODE_LABEL_FONT_SIZE_PX,
    strokeWidth: 0,
    bold: {
      color,
      face: GRAPH_FONT_FACE,
      size: NODE_LABEL_FONT_SIZE_PX,
      mod: '600',
    },
  };
}

/**
 * Resolves everything a mounted node record needs from the *canvas* rather than
 * from the data: the concrete shape, the truncated label, and — for the shapes
 * that draw their label inside — the font colour that stays readable on the
 * node's own fill. Both the force and the hierarchical path go through here.
 */
function resolveGraphNodePresentation(
  graph: MaterialsHypergraphVisGraph,
  theme: MaterialsHypergraphVisTheme,
): MaterialsHypergraphVisGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((node) => {
      const shape = resolveNodeShape(node);
      const font = resolveNodeFont(node, shape, theme);

      return {
        ...node,
        label: fitNodeRecordLabel(node.label),
        shape,
        ...(font ? { font } : {}),
      };
    }),
  };
}

/**
 * Applies an alpha to an edge colour string.
 *
 * Edges cannot use an `opacity` option — `Node.setOptions` validates and stores
 * `opacity`, but vis-network's Edge has no such field, so an `opacity` written to
 * an edge is kept in the DataSet and then ignored by every draw. Measured against
 * the real classes: a node written with `opacity: 0.03` draws at
 * `values.opacity = 0.03`, while an edge written with the same value still draws at
 * `values.opacity = 1`. The alpha therefore has to go into the colour itself,
 * which `getFormattingValues` passes straight through.
 *
 * Non-hex colours are returned untouched: a host can hand us any CSS colour, and
 * silently mangling it would be worse than leaving it unemphasised.
 */
export function withEdgeAlpha(color: string, alpha: number): string {
  const rgb = parseHexColor(color);
  if (!rgb) return color;
  const clamped = Math.max(0, Math.min(1, alpha));
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${clamped})`;
}

/**
 * Applies (or removes) an edge record's emphasis alpha. Records carry either a
 * plain colour string or the three-state object `buildEdgeColors` produces, so
 * both shapes are handled; the alpha goes on every state so a hovered or selected
 * edge stays consistent with its resting state.
 */
function tintEdgeRecord(
  color: MaterialsHypergraphVisEdgeRecord['color'],
  alpha: number,
  emphasised: boolean,
): MaterialsHypergraphVisEdgeRecord['color'] {
  const apply = (value: string) => (emphasised ? withEdgeAlpha(value, alpha) : value);

  if (typeof color === 'string') return apply(color);
  if (typeof color !== 'object' || color === null) return color;
  return {
    color: apply(color.color),
    hover: apply(color.hover),
    highlight: apply(color.highlight),
  };
}

/**
 * The neighbour index is O(edges) to build, and the hover path asks for it
 * every time the pointer moves to another node. Caching it per graph object is
 * enough: `graphRef.current` only changes when the data does.
 */
const neighbourIndexCache = new WeakMap<MaterialsHypergraphVisGraph, Map<string, string[]>>();

function getNeighbourIndex(graph: MaterialsHypergraphVisGraph) {
  const cached = neighbourIndexCache.get(graph);
  if (cached) return cached;

  const neighbours = buildNeighbourIndex(graph);
  neighbourIndexCache.set(graph, neighbours);
  return neighbours;
}

function buildNeighbourIndex(graph: MaterialsHypergraphVisGraph) {
  const sets = new Map<string, Set<string>>();
  const link = (nodeId: string, neighbourId: string) => {
    const known = sets.get(nodeId);
    if (known) known.add(neighbourId);
    else sets.set(nodeId, new Set([neighbourId]));
  };

  for (const edge of graph.edges) {
    link(edge.from, edge.to);
    link(edge.to, edge.from);
  }

  const neighbours = new Map<string, string[]>();
  for (const [nodeId, bucket] of sets) {
    neighbours.set(nodeId, Array.from(bucket));
  }
  return neighbours;
}

function seedNewNodePosition(
  nodeId: string,
  nodeCount: number,
  neighbourIds: readonly string[],
  knownPositions: Readonly<Record<string, GraphPosition>>,
): GraphPosition {
  const neighbourPositions: GraphPosition[] = [];

  for (const neighbourId of neighbourIds) {
    const position = knownPositions[neighbourId];
    if (position) neighbourPositions.push(position);
  }

  return positionNewGraphNode(initialGraphPosition(nodeId, nodeCount), neighbourPositions);
}

/**
 * Builds the render records for a graph. Nodes whose coordinates are already
 * known carry no `x`/`y` at all, so merging them into the live DataSet keeps the
 * settled position; every other node gets a seeded position (its neighbours'
 * centroid when a neighbour is mounted, the deterministic hash seed otherwise).
 *
 * `theme` only reaches the presentation fields (the label font colour of a node
 * whose label is drawn on its own fill); colours themselves live on the graph
 * records, which is what keeps a theme switch on the lightweight presentation
 * path.
 */
function buildRuntimeNodeRecords(
  graph: MaterialsHypergraphVisGraph,
  layout: MaterialsHypergraphVisLayout,
  knownPositions: Readonly<Record<string, GraphPosition>>,
  theme: MaterialsHypergraphVisTheme,
): MaterialsHypergraphVisNodeRecord[] {
  const presentedGraph = resolveGraphNodePresentation(graph, theme);

  if (layout === 'hierarchical') {
    return buildHierarchicalNodes(presentedGraph);
  }

  let hasAnyKnownPosition = false;
  for (const key in knownPositions) {
    if (Object.prototype.hasOwnProperty.call(knownPositions, key)) {
      hasAnyKnownPosition = true;
      break;
    }
  }

  let needsNeighbourIndex = false;
  if (hasAnyKnownPosition) {
    for (const node of presentedGraph.nodes) {
      if (!knownPositions[node.id]) {
        needsNeighbourIndex = true;
        break;
      }
    }
  }

  const neighbourIndex = needsNeighbourIndex ? getNeighbourIndex(graph) : null;
  const nodeCount = presentedGraph.nodes.length;

  return presentedGraph.nodes.map((node) => {
    const base = {
      ...node,
      fixed: false,
      physics: true,
    };

    if (knownPositions[node.id]) return base;

    const seed = neighbourIndex
      ? seedNewNodePosition(node.id, nodeCount, neighbourIndex.get(node.id) ?? [], knownPositions)
      : initialGraphPosition(node.id, nodeCount);

    return {
      ...base,
      ...seed,
    };
  });
}

/**
 * Edge records as mounted. The `arrows` field is dropped because the arrow
 * configuration is a *global* option here (see `buildEdgeArrowOptions`), and
 * labels are truncated once, at record build time, instead of per frame.
 */
function buildRuntimeEdges(
  edges: readonly MaterialsHypergraphVisEdgeRecord[],
): MaterialsHypergraphVisEdgeRecord[] {
  return edges.map((edge) => {
    const { arrows: _arrows, ...nextEdge } = edge;
    return nextEdge.label ? { ...nextEdge, label: fitEdgeRecordLabel(nextEdge.label) } : nextEdge;
  });
}

/**
 * Merges the next records into a live DataSet instead of clearing it.
 * `DataSet.update` spreads the incoming fields onto the stored item (vis-data
 * `_updateItem`), so any field the record leaves out keeps its current value —
 * that is what preserves settled coordinates across a data refresh. Ids that
 * disappeared from the graph are removed explicitly.
 */
function mergeDatasetItems<Item extends { id: string }>(dataset: DataSet<Item>, items: Item[]) {
  const nextIds = new Set(items.map((item) => item.id));
  const staleIds = dataset.getIds().filter((id) => !nextIds.has(String(id)));

  if (staleIds.length > 0) {
    dataset.remove(staleIds);
  }
  if (items.length > 0) {
    // `update` merges onto the stored item (vis-data `_updateItem`); the full
    // record is a valid partial payload for it, which vis-data's DeepPartial
    // signature cannot express for an unresolved item type.
    dataset.update(items as Parameters<DataSet<Item>['update']>[0]);
  }
}

/**
 * Minimal view of the runtime a merge needs: the two DataSets plus a way to read
 * live coordinates. The structural type keeps the merge callable from unit tests
 * without a canvas or a Network instance.
 */
export type MaterialsHypergraphVisMergeTarget = {
  network: Pick<Network, 'getPositions'>;
  nodes: DataSet<MaterialsHypergraphVisNodeRecord>;
  edges: DataSet<MaterialsHypergraphVisEdgeRecord>;
};

/**
 * Merges the next graph into the live DataSets without clearing them.
 * `DataSet.update` hands the NodeHandler exactly the payload it was given
 * (vis-data `update` pushes the input item into `params.data`), so omitting
 * x/y for a mounted node leaves its live position untouched while new nodes
 * arrive seeded. Ids that disappeared from the graph are removed explicitly.
 *
 * `knownPositions` lists the ids that must not be re-seeded. Pass the live
 * positions when they have already been read; omit it and they are read here.
 * Callers that already know which ids are mounted (a presentation refresh) can
 * pass a map of placeholders instead, which keeps the `getPositions` round trip
 * proportional to the delta rather than to the graph.
 *
 * `theme` is passed through to the node records (label font colour only).
 */
export function mergeGraphIntoRuntime(
  target: MaterialsHypergraphVisMergeTarget,
  graph: MaterialsHypergraphVisGraph,
  layout: MaterialsHypergraphVisLayout,
  theme: MaterialsHypergraphVisTheme,
  knownPositions?: Readonly<Record<string, GraphPosition>>,
) {
  const resolvedPositions =
    knownPositions ?? target.network.getPositions(target.nodes.getIds().map(String));

  mergeDatasetItems(target.nodes, buildRuntimeNodeRecords(graph, layout, resolvedPositions, theme));
  mergeDatasetItems(target.edges, buildRuntimeEdges(graph.edges));
}

/* -------------------------------------------------------------------------- */
/* Layout helpers                                                             */
/* -------------------------------------------------------------------------- */

function getForceLayoutPhysicsOptions(nodeCount: number) {
  const layoutOptions = buildLayoutOptions('forceAtlas2', Math.max(1, nodeCount), 'native');
  return typeof layoutOptions.physics === 'object'
    ? {
        ...layoutOptions.physics,
        enabled: true,
        stabilization: false,
      }
    : {
        enabled: true,
        stabilization: false,
      };
}

function reheatNetworkLayout(runtime: Runtime) {
  const nodeIds = runtime.nodes.getIds().map(String);
  const positions = runtime.network.getPositions(nodeIds);
  const nodeCount = Math.max(1, nodeIds.length);
  const spread = Math.min(18, Math.max(4, Math.sqrt(nodeCount) * 1.5));

  for (const [index, nodeId] of nodeIds.entries()) {
    const position = positions[nodeId];
    if (!position) continue;

    const angle = (index * 137.508 * Math.PI) / 180;
    const radius = spread * (0.5 + (index % 5) / 8);
    runtime.network.moveNode(
      nodeId,
      position.x + Math.cos(angle) * radius,
      position.y + Math.sin(angle) * radius,
    );
  }
}

function zoomNetwork(network: Network, factor: number) {
  const currentScale = network.getScale();
  network.moveTo({
    scale: clampNetworkZoom(currentScale * factor),
    animation: ZOOM_ANIMATION,
  });
}

function clearNetworkSelection(network: Network) {
  network.unselectAll();
}

/**
 * Publishes the layout state on the container so e2e and perf checks can wait
 * for a settled graph without reaching into vis internals. Mirrors
 * relationship-graph-react/src/canvas-renderer.ts:658-660.
 */
function setLayoutStatus(container: HTMLElement | null, status: LayoutStatus) {
  if (!container) return;
  container.dataset[LAYOUT_STATUS_DATASET_KEY] = status;
}

/**
 * Publishes which engine owns the coordinates, so an e2e or a support report can
 * tell a worker layout from the inline fallback without a devtools session.
 */
function setLayoutEngineStatus(container: HTMLElement | null, status: LayoutEngineStatus) {
  if (!container) return;
  container.dataset[LAYOUT_ENGINE_DATASET_KEY] = status;
}

/* -------------------------------------------------------------------------- */
/* Worker layout plumbing                                                     */
/* -------------------------------------------------------------------------- */

/**
 * The live coordinates of a mounted node. vis-network keeps them on
 * `network.body.nodes[id]`: the physics engine writes that object, and the
 * DataSet item only ever holds the position the node was mounted with.
 */
type VisBodyNode = {
  x?: number;
  y?: number;
};

/**
 * Reaches into `network.body.nodes`, which is internal structure. Every access
 * is guarded, and a `null` return makes the caller fall back to the DataSet path
 * rather than blanking the graph.
 */
function getNetworkBodyNodes(network: Network): Record<string, VisBodyNode> | null {
  try {
    const body = (network as unknown as { body?: { nodes?: unknown } }).body;
    const bodyNodes = body?.nodes;
    if (!bodyNodes || typeof bodyNodes !== 'object') return null;
    return bodyNodes as Record<string, VisBodyNode>;
  } catch {
    return null;
  }
}

function hasBodyPosition(node: VisBodyNode | undefined): node is { x: number; y: number } {
  return typeof node?.x === 'number' && typeof node.y === 'number';
}

/**
 * Reads the live positions of `nodeIds`, preferring the vis body. The
 * `getPositions` fallback is only reached when the internals changed shape, and
 * it is only ever called once per layout request — never per frame, because it
 * rounds every coordinate and allocates one `{x, y}` per node
 * (vis-network.esm.js:23600-23632).
 */
function readRuntimeNodePositions(runtime: Runtime, nodeIds: readonly string[]): Float64Array {
  const positions = new Float64Array(nodeIds.length * 2);
  const bodyNodes = getNetworkBodyNodes(runtime.network);

  if (bodyNodes) {
    let missing = false;
    for (let index = 0; index < nodeIds.length; index += 1) {
      const node = bodyNodes[nodeIds[index]];
      if (!hasBodyPosition(node)) {
        missing = true;
        break;
      }
      positions[index * 2] = node.x;
      positions[index * 2 + 1] = node.y;
    }
    if (!missing) return positions;
  }

  const fallback = runtime.network.getPositions(nodeIds.slice());
  for (let index = 0; index < nodeIds.length; index += 1) {
    const position = fallback[nodeIds[index]];
    positions[index * 2] = position?.x ?? 0;
    positions[index * 2 + 1] = position?.y ?? 0;
  }
  return positions;
}

/**
 * Writes one position frame straight onto the vis body scalars and redraws once.
 * This is what keeps the worker path cheap: no per-node `{id, x, y}` objects, no
 * per-node DataSet update, and no `network.moveNode`, which schedules a
 * `startSimulation` event per call (vis-network.esm.js:23744-23754).
 *
 * Returns false when the internals no longer look like a vis body, so the caller
 * can fall back to merging the frame through the DataSet.
 */
function writeBodyPositionFrame(
  network: Network,
  nodeIds: readonly string[],
  positions: Float32Array,
  skipNodeId: string | null,
): boolean {
  const bodyNodes = getNetworkBodyNodes(network);
  if (!bodyNodes) return false;

  // One live probe decides whether the whole frame can be written this way; a
  // frame with nothing to write is reported as applied.
  let probeIndex = -1;
  for (let index = 0; index < nodeIds.length; index += 1) {
    if (nodeIds[index] !== skipNodeId) {
      probeIndex = index;
      break;
    }
  }
  if (probeIndex === -1) return true;
  if (!hasBodyPosition(bodyNodes[nodeIds[probeIndex]])) return false;

  try {
    for (let index = 0; index < nodeIds.length; index += 1) {
      const nodeId = nodeIds[index];
      if (nodeId === skipNodeId) continue;
      const node = bodyNodes[nodeId];
      if (!node) continue;
      node.x = positions[index * 2];
      node.y = positions[index * 2 + 1];
    }
  } catch {
    return false;
  }

  network.redraw();
  return true;
}

/**
 * Fallback frame application. `DataSet.update` reaches `Node.setOptions`, which
 * is what moves the body node — but it parses x/y with `parseInt`, so this path
 * is a correct-but-quantised last resort, not the hot path.
 */
function writeDatasetPositionFrame(
  dataset: DataSet<MaterialsHypergraphVisNodeRecord>,
  nodeIds: readonly string[],
  positions: Float32Array,
  skipNodeId: string | null,
) {
  const items: Array<{ id: string; x: number; y: number }> = [];
  for (let index = 0; index < nodeIds.length; index += 1) {
    const nodeId = nodeIds[index];
    if (nodeId === skipNodeId) continue;
    if (!dataset.get(nodeId)) continue;
    items.push({ id: nodeId, x: positions[index * 2], y: positions[index * 2 + 1] });
  }
  if (items.length === 0) return;
  dataset.update(items as Parameters<DataSet<MaterialsHypergraphVisNodeRecord>['update']>[0]);
}

/* Emphasis state                                                             */
/* -------------------------------------------------------------------------- */

/**
 * What the last write put on screen. The emphasis is re-derived whenever this
 * stops matching the current selection, which is checked on every redraw rather
 * than driven by a selection event: vis-network's `selectNode` / `selectEdge`
 * callbacks are the one part of this pipeline that could not be verified from a
 * unit test, and reading the selection on redraw works as long as selection
 * works at all.
 */
type EmphasisSnapshot = {
  /** `node:<id>` or `edge:<id>`, empty when nothing is selected. */
  key: string;
  tierById: Map<string, EmphasisTier>;
  /** Every id the last write touched, so the next write knows what to restore. */
  emphasisedNodeIds: string[];
  emphasisedEdgeIds: string[];
  /**
   * The real title of every node that has had it blanked, keyed by id.
   *
   * vis-network has no way to hide a label without changing `label`: `Label.draw`
   * bails only on `elementOptions.label === undefined` (`vis-network.esm.js:20525`),
   * and `font.hidden` — which this canvas used to write — is never read anywhere in
   * the bundle. So the title is blanked to an empty string and stashed here, which
   * is also why it survives a selection change: the blanked value is what is in the
   * record by then.
   */
  hiddenLabels: Map<string, string>;
};

function createEmphasisSnapshot(): EmphasisSnapshot {
  return {
    key: '',
    tierById: new Map(),
    emphasisedNodeIds: [],
    emphasisedEdgeIds: [],
    hiddenLabels: new Map(),
  };
}

/* -------------------------------------------------------------------------- */
/* Export helpers                                                             */
/* -------------------------------------------------------------------------- */

function toContainerStyle(style?: CSSProperties) {
  return {
    width: '100%',
    height: '100%',
    minWidth: 0,
    minHeight: 0,
    ...style,
  } satisfies CSSProperties;
}

function getFallbackExportBackground(theme: MaterialsHypergraphVisTheme) {
  return theme === 'dark' ? '#020617' : '#f8fafc';
}

function isTransparentColor(color: string) {
  return (
    color === 'transparent' ||
    color === 'rgba(0, 0, 0, 0)' ||
    color === 'rgba(0,0,0,0)' ||
    color.endsWith(' / 0)')
  );
}

function resolveExportBackgroundColor(container: HTMLElement, theme: MaterialsHypergraphVisTheme) {
  let current: HTMLElement | null = container;

  while (current) {
    const backgroundColor = window.getComputedStyle(current).backgroundColor;
    if (backgroundColor && !isTransparentColor(backgroundColor)) {
      return backgroundColor;
    }
    current = current.parentElement;
  }

  return getFallbackExportBackground(theme);
}

function fillCanvasBackground(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  backgroundColor: string,
  fallbackBackgroundColor: string,
) {
  context.fillStyle = fallbackBackgroundColor;
  context.fillRect(0, 0, width, height);

  try {
    context.fillStyle = backgroundColor;
  } catch {
    context.fillStyle = fallbackBackgroundColor;
  }

  context.fillRect(0, 0, width, height);
}

function captureNetworkPng(container: HTMLElement, theme: MaterialsHypergraphVisTheme) {
  const canvas = container.querySelector('canvas');
  if (!(canvas instanceof HTMLCanvasElement)) return null;

  try {
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = canvas.width;
    exportCanvas.height = canvas.height;

    const context = exportCanvas.getContext('2d');
    if (!context) return null;

    const fallbackBackgroundColor = getFallbackExportBackground(theme);
    const backgroundColor = resolveExportBackgroundColor(container, theme);
    fillCanvasBackground(
      context,
      exportCanvas.width,
      exportCanvas.height,
      backgroundColor,
      fallbackBackgroundColor,
    );
    context.drawImage(canvas, 0, 0);

    return exportCanvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

function downloadDataUrl(dataUrl: string, fileName: string) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = fileName;
  link.click();
}

function getNodeRecord(dataset: DataSet<MaterialsHypergraphVisNodeRecord>, nodeId: string) {
  return dataset.get([nodeId])[0] ?? null;
}

function getEdgeRecord(dataset: DataSet<MaterialsHypergraphVisEdgeRecord>, edgeId: string) {
  return dataset.get([edgeId])[0] ?? null;
}

function syncSelectionCallbacks(
  selection: SelectionState,
  onSelectEntityId?: (entityId: string | null) => void,
  onSelectRelationId?: (relationId: string | null) => void,
) {
  onSelectEntityId?.(selection.entityId);
  onSelectRelationId?.(selection.relationId);
}

function emitCanvasAction(
  action: MaterialsHypergraphVisCanvasAction,
  onCanvasAction?: (action: MaterialsHypergraphVisCanvasAction) => void,
) {
  onCanvasAction?.(action);
}

export const MaterialsHypergraphVisCanvas = forwardRef<
  MaterialsHypergraphVisCanvasHandle,
  MaterialsHypergraphVisCanvasProps
>(function MaterialsHypergraphVisCanvas(
  {
    graph,
    theme = 'light',
    layout = 'forceAtlas2',
    layoutEngine = 'native',
    showEdgeArrows = true,
    showHoverEmphasis = true,
    className,
    style,
    focusEntityId = null,
    focusRelationId = null,
    onSelectEntityId,
    onSelectRelationId,
    onActivateEntityId,
    onActivateRelationId,
    onContextEntity,
    onCanvasAction,
    onLayoutChange,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const runtimeRef = useRef<Runtime | null>(null);
  const graphRef = useRef(graph);
  const graphSignatureRef = useRef<string | null>(null);
  /** Increments on structural data changes only, never for presentation changes. */
  const dataRevisionRef = useRef(0);
  /** Data revision whose post-stabilization auto-fit is still owed, if any. */
  const pendingFitRevisionRef = useRef<number | null>(null);
  /** True once the user panned, dragged a node or zoomed the camera. */
  const cameraTouchedRef = useRef(false);
  /** Which element kind the pointer is over, for the cursor only. */
  const hoveredKindRef = useRef<'node' | 'edge' | null>(null);
  const draggingRef = useRef(false);
  /** The container's own cursor, restored on unmount. */
  const defaultCursorRef = useRef<string>('');
  const hasDrawnOnceRef = useRef(false);
  const manualLayoutRunningRef = useRef(false);
  const stabilizationTimerRef = useRef<number | null>(null);
  const onSelectEntityIdRef = useRef(onSelectEntityId);
  const onSelectRelationIdRef = useRef(onSelectRelationId);
  const onActivateEntityIdRef = useRef(onActivateEntityId);
  const onActivateRelationIdRef = useRef(onActivateRelationId);
  const onContextEntityRef = useRef(onContextEntity);
  const onCanvasActionRef = useRef(onCanvasAction);
  const onLayoutChangeRef = useRef(onLayoutChange);
  const themeRef = useRef<MaterialsHypergraphVisTheme>(theme);
  const layoutRef = useRef<MaterialsHypergraphVisLayout>(layout);
  const layoutEngineRef = useRef<MaterialsHypergraphVisLayoutEngine>(layoutEngine);
  const showEdgeArrowsRef = useRef(showEdgeArrows);
  const selectionStateRef = useRef<SelectionState>({ entityId: null, relationId: null });
  /** Non-null only while the worker layout owns the coordinates. */
  const workerLayoutRef = useRef<WorkerLayoutState | null>(null);
  const initialDrawFrameRef = useRef(0);
  const layoutFitTimerRef = useRef<number | null>(null);
  const resizeFrameRef = useRef(0);

  useEffect(() => {
    onSelectEntityIdRef.current = onSelectEntityId;
  }, [onSelectEntityId]);

  useEffect(() => {
    onSelectRelationIdRef.current = onSelectRelationId;
  }, [onSelectRelationId]);

  useEffect(() => {
    onActivateEntityIdRef.current = onActivateEntityId;
  }, [onActivateEntityId]);

  useEffect(() => {
    onActivateRelationIdRef.current = onActivateRelationId;
  }, [onActivateRelationId]);

  useEffect(() => {
    onContextEntityRef.current = onContextEntity;
  }, [onContextEntity]);

  useEffect(() => {
    onCanvasActionRef.current = onCanvasAction;
  }, [onCanvasAction]);

  useEffect(() => {
    onLayoutChangeRef.current = onLayoutChange;
  }, [onLayoutChange]);

  const clearStabilizationTimer = () => {
    if (stabilizationTimerRef.current === null) return;
    window.clearTimeout(stabilizationTimerRef.current);
    stabilizationTimerRef.current = null;
  };

  const clearInitialDrawFrame = () => {
    if (!initialDrawFrameRef.current) return;
    window.cancelAnimationFrame(initialDrawFrameRef.current);
    initialDrawFrameRef.current = 0;
  };

  const clearLayoutFitTimer = () => {
    if (layoutFitTimerRef.current === null) return;
    window.clearTimeout(layoutFitTimerRef.current);
    layoutFitTimerRef.current = null;
  };

  const clearResizeFrame = () => {
    if (!resizeFrameRef.current) return;
    window.cancelAnimationFrame(resizeFrameRef.current);
    resizeFrameRef.current = 0;
  };

  /**
   * `fitIfUntouched` semantics: automatic fits never move a camera the user has
   * taken over (relationship-graph-react/src/canvas-renderer.ts:700-702).
   * Explicit requests — a focus prop, a layout switch, the zoom/fit buttons —
   * are not routed through this and always win.
   */
  const fitNetworkIfUntouched = (network: Network, options: FitOptions) => {
    if (cameraTouchedRef.current) return;
    fitNetwork(network, { maxZoomLevel: NETWORK_AUTO_FIT_MAX_ZOOM, ...options });
  };

  const scheduleResizeDraw = () => {
    if (resizeFrameRef.current) return;
    resizeFrameRef.current = window.requestAnimationFrame(() => {
      resizeFrameRef.current = 0;
      drawRuntime(false);
    });
  };

  const drawRuntime = (shouldFit: boolean) => {
    const runtime = runtimeRef.current;
    const container = containerRef.current;
    if (!runtime || !container) return;

    const { width, height } = container.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;

    runtime.network.redraw();
    if (runtime.nodes.length > 0 && shouldFit) {
      fitNetworkIfUntouched(runtime.network, { animation: false });
    }
  };

  /**
   * Publishes the cursor for the current pointer state. Called from the hover and
   * drag handlers rather than from an animation frame: the cursor only changes
   * when the pointer changes target.
   */
  const syncCanvasCursor = () => {
    const container = containerRef.current;
    if (!container) return;
    container.style.cursor = cursorForInteraction(
      hoveredKindRef.current,
      draggingRef.current,
      getInteractionOptions(graphRef.current.nodes.length, graphRef.current.edges.length)
        .dragNodes === true,
    );
  };

  const scheduleInitialDraw = () => {
    clearInitialDrawFrame();
    initialDrawFrameRef.current = window.requestAnimationFrame(() => {
      initialDrawFrameRef.current = 0;
      drawRuntime(true);
    });
  };

  /**
   * Wheel zoom, owned by this component rather than left to vis-network.
   *
   * Two reasons. vis-network only reads the *sign* of `deltaY` and steps a fixed
   * ±10% per event, ignoring `deltaMode`, and it treats a trackpad pinch
   * (`ctrlKey` + pixel deltas) as an ordinary wheel; the mapping below normalises
   * line/page deltas and gives pinch its own distance constant, which is what the
   * reference renderer does (`relationship-graph-react/src/canvas-renderer.ts:83-102`,
   * `:1189-1204`). And it is attached to the canvas element it created, inside the
   * container: if anything between the pointer and that canvas consumes the event
   * — an app-level wheel handler, an overlay, a scroll lock — the graph silently
   * stops zooming while the page still scrolls. A capture-phase listener on the
   * container fires before any of that, and stopping propagation keeps the page
   * from scrolling under the graph.
   *
   * `interaction.zoomView` is turned off in `getInteractionOptions` so the two
   * handlers can never both apply a step to the same event.
   */
  const handleContainerWheel = (event: WheelEvent) => {
    const runtime = runtimeRef.current;
    const container = containerRef.current;
    if (!runtime || !container) return;

    // A trackpad pinch arrives as a ctrl-modified wheel event with pixel deltas.
    const pinch = event.ctrlKey && event.deltaMode === 0;
    const lineHeight = 16;
    const pageHeight = container.clientHeight || 800;
    const scalePerUnit =
      event.deltaMode === 1 ? lineHeight : event.deltaMode === 2 ? pageHeight : 1;
    const delta = event.deltaY * scalePerUnit;

    event.preventDefault();
    // Stop here so a page-level wheel/scroll handler cannot also act on the event.
    event.stopPropagation();

    if (delta === 0 || !Number.isFinite(delta)) return;

    const distance = pinch ? WHEEL_PINCH_ZOOM_DISTANCE : WHEEL_MOUSE_ZOOM_DISTANCE;
    const currentScale = clampNetworkZoom(runtime.network.getScale());
    const nextScale = clampNetworkZoom(
      currentScale * Math.exp((-delta * Math.log(1.5)) / distance),
    );
    if (nextScale === currentScale) return;

    const bounds = container.getBoundingClientRect();
    const anchor = computeZoomAnchor(
      { x: event.clientX - bounds.left, y: event.clientY - bounds.top },
      { width: bounds.width, height: bounds.height },
      runtime.network.getViewPosition(),
      currentScale,
      nextScale,
    );
    if (!anchor) return;

    // The camera now belongs to the user: the automatic fits must stand down.
    cameraTouchedRef.current = true;
    runtime.network.moveTo({ position: anchor.position, scale: anchor.scale, animation: false });
  };
  const handleContainerWheelRef = useRef(handleContainerWheel);
  useEffect(() => {
    handleContainerWheelRef.current = handleContainerWheel;
  });

  /**
   * The listener goes on `window` in the capture phase, not on the container.
   *
   * A host that wants the page to keep scrolling puts `stopPropagation()` on a
   * wheel handler of its own — an ancestor of this canvas, at the capture phase —
   * which cancels the graph's zoom before either vis-network's canvas listener or
   * a listener on this container ever sees the event. `window` capture is the one
   * stage that runs before any element's handler, so nothing a host adds lower
   * down can suppress the zoom. `handleContainerWheel` checks the event target
   * against the container, so a wheel over another part of the page is ignored.
   */
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const listener = (event: WheelEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || !container.contains(target)) return;
      handleContainerWheelRef.current(event);
    };

    window.addEventListener('wheel', listener, { capture: true, passive: false });
    return () => {
      window.removeEventListener('wheel', listener, { capture: true });
    };
  }, []);

  /**
   * Presentation-only refresh: theme and arrow changes, plus data refreshes that
   * keep the graph structure. Every non-positional field is merged, because the
   * node and edge records carry the theme-derived colours *and* the label, size
   * and shape fields — refreshing colours alone would leave a renamed label or a
   * resized node waiting for the next structural change. Coordinates are still
   * preserved: mounted nodes merge without `x`/`y`, so the layout, the physics
   * engine, the revision counter and the camera are all left alone.
   */
  const applyPresentation = (
    nextGraph: MaterialsHypergraphVisGraph,
    nextTheme: MaterialsHypergraphVisTheme,
    nextArrows: boolean,
    shouldRefreshOptions: boolean,
  ) => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    // `knownPositions` lists the ids whose coordinates the merge must leave
    // alone, and on this path that is every mounted id: the structural signature
    // already proved the id set is unchanged, so nothing here may be re-seeded.
    // Marking them by presence also keeps the `getPositions` round trip out of a
    // plain recolour; the placeholder values are never read, because a known id
    // produces a record without `x`/`y`, and an unknown id is still seeded.
    const knownPositions: Record<string, GraphPosition> = {};
    for (const nodeId of runtime.nodes.getIds()) {
      knownPositions[String(nodeId)] = { x: 0, y: 0 };
    }

    mergeGraphIntoRuntime(runtime, nextGraph, layoutRef.current, nextTheme, knownPositions);

    if (shouldRefreshOptions) {
      runtime.network.setOptions(
        buildPresentationOptions(nextTheme, nextGraph.edges.length, nextArrows),
      );
    }
    invalidateEmphasis();
    runtime.network.redraw();
  };

  /* ------------------------------------------------------------------------ */
  /* Selection emphasis                                                       */
  /* ------------------------------------------------------------------------ */

  const emphasisRef = useRef<EmphasisSnapshot>(createEmphasisSnapshot());

  /**
   * The emphasis is recomputed from the selection on every redraw, and written
   * only when the selection actually changed.
   *
   * Reading the selection here rather than reacting to vis-network's `selectNode`
   * / `selectEdge` callbacks is deliberate. Those callbacks were the one link in
   * this pipeline that could not be verified without a browser, and when they did
   * not fire the whole effect silently did nothing. Selection state, by contrast,
   * is what vis-network draws its own selection highlight from, so if the user can
   * see a node selected, this sees it too.
   *
   * The comparison is a string and the write happens once per selection change —
   * not per frame — so a redraw costs one array read.
   */
  const applySelectionEmphasis = () => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    const snapshot = emphasisRef.current;
    if (!showHoverEmphasisRef.current) {
      if (snapshot.key === '') return;
      snapshot.key = '';
      snapshot.tierById = new Map();
      writeEmphasis(snapshot.tierById);
      return;
    }

    const selectedNodeIds = runtime.network.getSelectedNodes();
    const selectedEdgeIds = runtime.network.getSelectedEdges();
    const selectedNodeId = selectedNodeIds[0];
    const selectedEdgeId = selectedEdgeIds[0];

    // An edge roots at its relation end: an edge always runs between a relation
    // node and an entity, and rooting there keeps the selected line itself inside
    // the emphasised neighbourhood.
    const selectedEdge =
      typeof selectedEdgeId === 'string' ? getEdgeRecord(runtime.edges, selectedEdgeId) : null;
    const rootId =
      typeof selectedNodeId === 'string' ? selectedNodeId : (selectedEdge?.from ?? null);

    const key =
      typeof selectedNodeId === 'string'
        ? `node:${selectedNodeId}`
        : selectedEdge
          ? `edge:${selectedEdgeId}`
          : '';
    if (key === snapshot.key) return;
    snapshot.key = key;

    if (!rootId) {
      snapshot.tierById = new Map();
      writeEmphasis(snapshot.tierById);
      return;
    }

    const graph = graphRef.current;
    const depths = computeHoverDepths(getNeighbourIndex(graph), rootId);
    const tierById = new Map<string, EmphasisTier>();
    if (depths.size > 0) {
      for (const node of graph.nodes) {
        const tier = emphasisTierForDepth(depths.get(node.id));
        if (tier !== 'focus') tierById.set(node.id, tier);
      }
    }
    snapshot.tierById = tierById;
    writeEmphasis(tierById);
  };

  /**
   * Writes the settled emphasis in one pass, then remembers exactly which ids it
   * touched so the next write can put them back.
   *
   * Opacity only, and for nodes that is the `opacity` option; for edges it has to
   * be the colour's own alpha (see `withEdgeAlpha`). No colour is mixed towards
   * the background, so a faded element keeps its hue and with it the per-kind
   * colour coding, and one set of numbers works in both themes.
   *
   * The muted tier also loses its title. vis-network has no way to hide a label
   * without changing `label` itself — `Label.draw` bails only when the label is
   * empty (`vis-network.esm.js:20525`) — so the text is blanked and the real value
   * kept in the snapshot, ready to be put back.
   */
  const writeEmphasis = (tierById: ReadonlyMap<string, EmphasisTier>) => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    const snapshot = emphasisRef.current;

    const neighbourIds = new Set<string>();
    const mutedIds = new Set<string>();
    for (const [id, tier] of tierById) {
      if (tier === 'neighbour') neighbourIds.add(id);
      else if (tier === 'muted') mutedIds.add(id);
    }

    /**
     * One pass over the graph, writing every element.
     *
     * An incremental variant was written and measured, and it is *slower* here:
     * selecting one node puts almost every node in the muted tier, so "only the
     * affected elements" is very nearly "all of them" while the bookkeeping adds a
     * second traversal over what the previous write touched. On a 1200-node /
     * 2500-edge graph the full pass visits 3,698 elements and the incremental one
     * 7,252. The full pass is both simpler and cheaper at this ratio, so it stays.
     */
    const nodePayload: Array<Record<string, unknown>> = [];
    const emphasisedNodeIds: string[] = [];
    for (const node of graphRef.current.nodes) {
      const muted = mutedIds.has(node.id);
      const neighbour = neighbourIds.has(node.id);
      if (muted || neighbour) emphasisedNodeIds.push(node.id);

      // The muted tier loses its title. vis-network has no way to hide a label
      // without changing `label` itself — `Label.draw` bails only when it is empty
      // (`vis-network.esm.js:20525`) — so the real text is stashed once and blanked
      // from then on. Reading the stash back is what restores it.
      let label: string;
      if (muted) {
        if (!snapshot.hiddenLabels.has(node.id)) {
          snapshot.hiddenLabels.set(node.id, node.label);
        }
        label = '';
      } else {
        const stashed = snapshot.hiddenLabels.get(node.id);
        if (stashed !== undefined) {
          label = stashed;
          snapshot.hiddenLabels.delete(node.id);
        } else {
          label = node.label;
        }
      }

      nodePayload.push({
        id: node.id,
        label,
        opacity: muted
          ? emphasisTierOpacity('muted')
          : neighbour
            ? emphasisTierOpacity('neighbour')
            : 1,
      });
    }

    const edgePayload: Array<Record<string, unknown>> = [];
    const emphasisedEdgeIds: string[] = [];
    for (const edge of graphRef.current.edges) {
      // An edge is related only when both of its ends are, matching the
      // reference's `hoverMuteForEdge`
      // (relationship-graph-react/src/canvas-renderer.ts:361-374).
      const muted = mutedIds.has(edge.from) || mutedIds.has(edge.to);
      if (muted) emphasisedEdgeIds.push(edge.id);
      edgePayload.push({
        id: edge.id,
        // Edges have no `opacity` that reaches the renderer, so the alpha goes into
        // the colour (see `withEdgeAlpha`). The source of truth is the record's own
        // colour, which nothing here overwrites, so a restore cannot stack a second
        // alpha on top of the first.
        color: muted
          ? tintEdgeRecord(edge.color, emphasisTierEdgeOpacity('muted'), true)
          : edge.color,
      });
    }

    if (nodePayload.length > 0) {
      runtime.nodes.update(nodePayload as Parameters<typeof runtime.nodes.update>[0]);
    }
    if (edgePayload.length > 0) {
      runtime.edges.update(edgePayload as Parameters<typeof runtime.edges.update>[0]);
    }
    snapshot.emphasisedNodeIds = emphasisedNodeIds;
    snapshot.emphasisedEdgeIds = emphasisedEdgeIds;
  };

  /**
   * The snapshot must be discarded when the graph is rebuilt, so the next redraw
   * re-derives the tiers against the new node and edge ids.
   */
  const invalidateEmphasis = () => {
    emphasisRef.current.key = '';
    emphasisRef.current.tierById = new Map();
  };

  /**
   * Emphasis is opt-in. `showHoverEmphasis` keeps its name from the hover-based
   * version of this feature; the trigger is the selection.
   */
  const showHoverEmphasisRef = useRef(showHoverEmphasis);

  /* ------------------------------------------------------------------------ */
  /* Worker layout                                                            */
  /* ------------------------------------------------------------------------ */

  /** Publishes which engine owns the coordinates right now. */
  const publishLayoutEngineStatus = () => {
    setLayoutEngineStatus(containerRef.current, workerLayoutRef.current?.mode ?? 'native');
  };

  /**
   * Node and link payload for one layout request. Node ids come out in DataSet
   * order, and that order is what a position frame indexes into. Coordinates come
   * from the live vis body, so an initialize resumes exactly where the graph is.
   */
  const collectWorkerLayoutInput = (runtime: Runtime) => {
    const nodeIds = runtime.nodes.getIds().map(String);
    const positions = readRuntimeNodePositions(runtime, nodeIds);
    const nodes: GraphLayoutNodeInput[] = nodeIds.map((id, index) => ({
      id,
      x: positions[index * 2],
      y: positions[index * 2 + 1],
    }));
    const links: GraphLayoutLinkInput[] = graphRef.current.edges.map((edge) => ({
      source: edge.from,
      target: edge.to,
    }));

    return { nodeIds, nodes, links };
  };

  const postWorkerRequest = (state: WorkerLayoutState, request: GraphLayoutWorkerRequest) => {
    state.pendingRevision = request.revision;
    state.transport?.post(request);
  };

  /**
   * Applies one position frame. Only the frame that answers the newest request is
   * used; anything older describes a layout state the canvas has already
   * replaced (relationship-graph-react/src/relationship-graph.tsx:318-319).
   */
  const applyWorkerPositionFrame = (
    state: WorkerLayoutState,
    revision: number,
    positions: Float32Array,
    settled: boolean,
  ) => {
    const runtime = runtimeRef.current;
    if (!runtime || revision !== state.pendingRevision) return;

    if (!writeBodyPositionFrame(runtime.network, state.nodeIds, positions, state.draggedNodeId)) {
      // Internal shape changed: merge the frame through the DataSet instead of
      // leaving the graph frozen.
      writeDatasetPositionFrame(runtime.nodes, state.nodeIds, positions, state.draggedNodeId);
      runtime.network.redraw();
    }

    if (!settled) return;

    setLayoutStatus(containerRef.current, 'settled');
    if (pendingFitRevisionRef.current !== dataRevisionRef.current) return;
    pendingFitRevisionRef.current = null;
    fitNetworkIfUntouched(runtime.network, { animation: FIT_ANIMATION });
  };

  /**
   * Builds the transport. The state object is filled in afterwards because the
   * transport reports a synchronous fallback while it is still being built; the
   * mode is then read back from the transport itself.
   */
  const createWorkerLayoutState = (): WorkerLayoutState => {
    const state: WorkerLayoutState = {
      transport: null,
      nodeIds: [],
      pendingRevision: 0,
      draggedNodeId: null,
      mode: 'worker',
    };
    state.transport = createGraphLayoutTransport(
      (revision, positions, settled) => {
        applyWorkerPositionFrame(state, revision, positions, settled);
      },
      () => {
        state.mode = 'inline';
        publishLayoutEngineStatus();
      },
    );
    state.mode = state.transport.mode;

    return state;
  };

  /**
   * Starts — or restarts — the worker layout. A fresh transport owns no
   * simulation, so it is initialized with the current coordinates; an existing one
   * only needs the graph re-sent, and that reheat is exactly what the reference
   * engine does for an update.
   */
  const startWorkerLayout = () => {
    const runtime = runtimeRef.current;
    if (!runtime || layoutEngineRef.current !== 'worker') return;

    let state = workerLayoutRef.current;
    const isFresh = state === null;
    if (!state) {
      state = createWorkerLayoutState();
      workerLayoutRef.current = state;
    }

    const { nodeIds, nodes, links } = collectWorkerLayoutInput(runtime);
    state.nodeIds = nodeIds;

    if (isFresh) {
      postWorkerRequest(state, {
        type: 'initialize',
        revision: state.pendingRevision + 1,
        nodes,
        links,
        reduceMotion:
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      });
    } else {
      postWorkerRequest(state, {
        type: 'update',
        revision: state.pendingRevision + 1,
        nodes,
        links,
      });
    }

    publishLayoutEngineStatus();
  };

  /**
   * Re-sends the current graph to a *running* worker layout, which is needed when
   * the springs changed (a rewiring) but nothing was added or removed. Does
   * nothing when the worker layout is not active, so it can be called from the
   * shared data path.
   */
  const refreshWorkerLayout = () => {
    const runtime = runtimeRef.current;
    const state = workerLayoutRef.current;
    if (!runtime || !state) return;

    const { nodeIds, nodes, links } = collectWorkerLayoutInput(runtime);
    state.nodeIds = nodeIds;
    postWorkerRequest(state, {
      type: 'update',
      revision: state.pendingRevision + 1,
      nodes,
      links,
    });
  };

  /** Terminates the worker layout. A no-op unless the worker is the active engine. */
  const stopWorkerLayout = () => {
    const state = workerLayoutRef.current;
    if (!state) return;

    workerLayoutRef.current = null;
    state.transport?.terminate();
    publishLayoutEngineStatus();
  };

  const pinWorkerLayoutNode = (nodeId: string | null) => {
    const runtime = runtimeRef.current;
    const state = workerLayoutRef.current;
    if (!runtime || !state || !nodeId) return;

    const node = getNetworkBodyNodes(runtime.network)?.[nodeId];
    if (!hasBodyPosition(node)) return;

    state.draggedNodeId = nodeId;
    postWorkerRequest(state, {
      type: 'pin',
      revision: state.pendingRevision + 1,
      id: nodeId,
      x: node.x,
      y: node.y,
    });
  };

  /**
   * Hands a dropped node back to the simulation. `pin` comes first because the
   * frame path deliberately skipped this node while it was dragged, so the engine
   * still holds it at the grab point: pinning is what teleports it to the drop
   * point. `release` then unpins it, which is what vis-network's own drag does
   * when its physics is enabled.
   */
  const releaseWorkerLayoutNode = (nodeId: string | null) => {
    const runtime = runtimeRef.current;
    const state = workerLayoutRef.current;
    if (!runtime || !state || !nodeId) return;

    state.draggedNodeId = null;
    const node = getNetworkBodyNodes(runtime.network)?.[nodeId];
    if (hasBodyPosition(node)) {
      postWorkerRequest(state, {
        type: 'pin',
        revision: state.pendingRevision + 1,
        id: nodeId,
        x: node.x,
        y: node.y,
      });
    }
    postWorkerRequest(state, {
      type: 'release',
      revision: state.pendingRevision + 1,
      id: nodeId,
    });
  };

  /**
   * Applies a `layoutEngine` prop change. Native hands the coordinates back to
   * vis-network physics at their current values; worker stops that physics and
   * starts the transport. Either way the swap is explicit and the camera is left
   * alone.
   */
  const applyLayoutEngineToRuntime = (nextEngine: MaterialsHypergraphVisLayoutEngine) => {
    const runtime = runtimeRef.current;
    layoutEngineRef.current = nextEngine;

    if (!runtime) {
      publishLayoutEngineStatus();
      return;
    }

    if (nextEngine === 'worker') {
      runtime.network.stopSimulation();
    } else {
      stopWorkerLayout();
    }

    runtime.network.setOptions(
      buildOptions(
        themeRef.current,
        runtime.nodes.length,
        runtime.edges.length,
        layoutRef.current,
        showEdgeArrowsRef.current,
        nextEngine,
      ),
    );

    if (layoutRef.current === 'forceAtlas2') {
      setLayoutStatus(containerRef.current, 'running');
      if (nextEngine === 'worker') {
        startWorkerLayout();
      } else {
        runtime.network.startSimulation();
      }
    }

    publishLayoutEngineStatus();
  };

  /**
   * Full relayout: new nodes are seeded, options are rebuilt (which re-enables
   * physics for the force layout) and the engine restarts. This is the only
   * path that owns the physics switch, together with the explicit
   * start/stop layout handle methods.
   */
  const applyRelayout = (nextGraph: MaterialsHypergraphVisGraph) => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    const currentLayout = layoutRef.current;
    dataRevisionRef.current += 1;
    pendingFitRevisionRef.current = dataRevisionRef.current;
    hasDrawnOnceRef.current = false;
    manualLayoutRunningRef.current = false;
    clearStabilizationTimer();
    clearLayoutFitTimer();
    runtime.network.stopSimulation();
    mergeGraphIntoRuntime(runtime, nextGraph, currentLayout, themeRef.current);
    invalidateEmphasis();
    runtime.network.setOptions(
      buildOptions(
        themeRef.current,
        nextGraph.nodes.length,
        nextGraph.edges.length,
        currentLayout,
        showEdgeArrowsRef.current,
        layoutEngineRef.current,
      ),
    );

    if (currentLayout === 'forceAtlas2') {
      setLayoutStatus(containerRef.current, 'running');
      if (layoutEngineRef.current === 'worker') {
        startWorkerLayout();
      } else {
        runtime.network.startSimulation();
      }
    } else {
      setLayoutStatus(containerRef.current, 'settled');
    }

    scheduleInitialDraw();
  };

  const updateRuntimeGraph = (
    nextGraph: MaterialsHypergraphVisGraph,
    previousGraph: MaterialsHypergraphVisGraph,
  ) => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    const action = decideLayoutAction(previousGraph, nextGraph, layoutRef.current);

    if (action === 'keep-positions') {
      // Merge only. Existing coordinates are the layout, so the physics engine
      // is left exactly as it is: the previous implementation called
      // `setOptions({ physics: false })` here, which froze the simulation for
      // every later data change (a theme switch was enough to trigger it).
      mergeGraphIntoRuntime(runtime, nextGraph, layoutRef.current, themeRef.current);
      invalidateEmphasis();
      runtime.network.setOptions({
        ...buildPresentationOptions(
          themeRef.current,
          nextGraph.edges.length,
          showEdgeArrowsRef.current,
        ),
        // An edge-only change can cross the draw-throttle thresholds, so the
        // interaction block is refreshed too.
        interaction: getInteractionOptions(nextGraph.nodes.length, nextGraph.edges.length),
      });
      runtime.network.redraw();

      // A rewiring keeps every node, so the positions stay valid — but the worker
      // simulation still holds the old springs and has to be told about the new
      // ones. Only reachable when the worker layout is actually running.
      if (layoutEngineRef.current === 'worker' && !hasSameGraphTopology(previousGraph, nextGraph)) {
        refreshWorkerLayout();
      }
      return;
    }

    if (action === 'noop') return;

    applyRelayout(nextGraph);
  };

  const applyLayoutToRuntime = (
    nextLayout: MaterialsHypergraphVisLayout,
    shouldEmitAction: boolean,
  ) => {
    const runtime = runtimeRef.current;
    layoutRef.current = nextLayout;

    if (!runtime) return;

    const currentGraph = graphRef.current;
    manualLayoutRunningRef.current = false;
    hasDrawnOnceRef.current = false;
    pendingFitRevisionRef.current = null;
    clearStabilizationTimer();
    clearLayoutFitTimer();
    runtime.network.stopSimulation();
    // Switching to the hierarchy grid means the worker must let go of the
    // coordinates, otherwise it keeps overwriting the grid it cannot see.
    if (nextLayout === 'hierarchical') stopWorkerLayout();
    mergeGraphIntoRuntime(runtime, currentGraph, nextLayout, themeRef.current);
    runtime.network.setOptions(
      buildOptions(
        themeRef.current,
        currentGraph.nodes.length,
        currentGraph.edges.length,
        nextLayout,
        showEdgeArrowsRef.current,
        layoutEngineRef.current,
      ),
    );

    if (nextLayout === 'forceAtlas2') {
      if (layoutEngineRef.current === 'worker') {
        // The worker reheat is the `update` request: alpha = max(0.35, alpha) on
        // the engine side. Re-seeding the coordinates here would fight the
        // simulation, so `reheatNetworkLayout` stays on the native path only.
        setLayoutStatus(containerRef.current, 'running');
        startWorkerLayout();
      } else {
        reheatNetworkLayout(runtime);
        setLayoutStatus(containerRef.current, 'running');
        runtime.network.startSimulation();
      }
      layoutFitTimerRef.current = window.setTimeout(() => {
        layoutFitTimerRef.current = null;
        fitNetwork(runtime.network, { animation: FIT_ANIMATION });
      }, 520);
    } else {
      setLayoutStatus(containerRef.current, 'settled');
    }

    // Switching the layout is an explicit user action, so the camera follows
    // even when the user has moved it before.
    fitNetwork(runtime.network, { animation: FIT_ANIMATION });

    if (shouldEmitAction) {
      onLayoutChangeRef.current?.(nextLayout);
      emitCanvasAction({ type: 'layout-change', layout: nextLayout }, onCanvasActionRef.current);
    }
  };

  /**
   * Single entry point for graph, theme and arrow prop changes. The structural
   * signature decides between the cheap presentation path and the data path
   * (same split as relationship-graph-react/src/relationship-graph.tsx:347-351);
   * the presentation path never bumps the data revision, never relayouts and
   * never moves the camera.
   */
  useEffect(() => {
    const runtime = runtimeRef.current;
    const previousGraph = graphRef.current;
    const nextSignature = buildGraphSignature(graph);
    const isNewGraphObject = previousGraph !== graph;
    const themeChanged = themeRef.current !== theme;
    const arrowsChanged = showEdgeArrowsRef.current !== showEdgeArrows;
    const structurallyChanged = graphSignatureRef.current !== nextSignature;

    graphRef.current = graph;
    themeRef.current = theme;
    showEdgeArrowsRef.current = showEdgeArrows;

    if (!runtime) {
      // The mount effect builds the Network from these refs.
      graphSignatureRef.current = nextSignature;
      return;
    }

    if (!structurallyChanged) {
      if (isNewGraphObject || themeChanged || arrowsChanged) {
        applyPresentation(graph, theme, showEdgeArrows, themeChanged || arrowsChanged);
      }
      return;
    }

    graphSignatureRef.current = nextSignature;
    updateRuntimeGraph(graph, previousGraph);
  }, [graph, theme, showEdgeArrows]);

  useEffect(() => {
    if (layoutRef.current === layout) return;
    applyLayoutToRuntime(layout, false);
  }, [layout]);

  /**
   * Turning the emphasis off has to restore colours that are already written into
   * the canvas, and turning it on has to leave the state clean rather than
   * half-tweened.
   */
  useEffect(() => {
    showHoverEmphasisRef.current = showHoverEmphasis;
    // Re-derive on the next redraw: the snapshot keys off the previous value, so
    // it has to be discarded for the new one to take effect either way.
    emphasisRef.current.key = '\u0000';
    runtimeRef.current?.network.redraw();
  }, [showHoverEmphasis]);

  useEffect(() => {
    if (layoutEngineRef.current === layoutEngine) return;
    applyLayoutEngineToRuntime(layoutEngine);
  }, [layoutEngine]);

  useImperativeHandle(
    ref,
    () => ({
      zoomIn() {
        const runtime = runtimeRef.current;
        if (!runtime) return;
        zoomNetwork(runtime.network, 1.2);
      },
      zoomOut() {
        const runtime = runtimeRef.current;
        if (!runtime) return;
        zoomNetwork(runtime.network, 1 / 1.2);
      },
      fitView() {
        const runtime = runtimeRef.current;
        if (!runtime) return;
        fitNetwork(runtime.network, { animation: FIT_ANIMATION });
      },
      clearSelection() {
        const runtime = runtimeRef.current;
        if (!runtime) return;
        clearNetworkSelection(runtime.network);
        selectionStateRef.current = { entityId: null, relationId: null };
        syncSelectionCallbacks(
          selectionStateRef.current,
          onSelectEntityIdRef.current,
          onSelectRelationIdRef.current,
        );
      },
      focusEntity(entityId: string) {
        const runtime = runtimeRef.current;
        if (!runtime || !runtime.nodes.get(entityId)) return;
        focusNetworkNode(runtime.network, entityId);
      },
      focusRelation(relationId: string) {
        const runtime = runtimeRef.current;
        const relationNodeId = `rel:${relationId}`;
        if (!runtime || !runtime.nodes.get(relationNodeId)) return;
        focusNetworkNode(runtime.network, relationNodeId);
      },
      capturePng() {
        const container = containerRef.current;
        if (!container) return null;
        return captureNetworkPng(container, themeRef.current);
      },
      downloadPng(fileName = 'materials-hypergraph.png') {
        const container = containerRef.current;
        if (!container) return null;
        const dataUrl = captureNetworkPng(container, themeRef.current);
        if (!dataUrl) return null;
        downloadDataUrl(dataUrl, fileName);
        emitCanvasAction({ type: 'screenshot', dataUrl }, onCanvasActionRef.current);
        return dataUrl;
      },
      async enterFullscreen() {
        const container = containerRef.current;
        if (!container || !container.requestFullscreen) return;
        await container.requestFullscreen();
      },
      async exitFullscreen() {
        if (!document.fullscreenElement || !document.exitFullscreen) return;
        await document.exitFullscreen();
      },
      async toggleFullscreen() {
        const container = containerRef.current;
        if (!container) return;
        if (document.fullscreenElement) {
          if (document.exitFullscreen) {
            await document.exitFullscreen();
          }
          return;
        }
        if (container.requestFullscreen) {
          await container.requestFullscreen();
        }
      },
      startLayout() {
        const runtime = runtimeRef.current;
        if (!runtime) return;
        if (layoutRef.current === 'hierarchical') {
          return;
        }
        manualLayoutRunningRef.current = true;
        if (stabilizationTimerRef.current !== null) {
          window.clearTimeout(stabilizationTimerRef.current);
          stabilizationTimerRef.current = null;
        }
        if (layoutEngineRef.current === 'worker') {
          // The engine-side reheat (`alpha = max(0.35, alpha)`) is the restart.
          setLayoutStatus(containerRef.current, 'running');
          startWorkerLayout();
          return;
        }
        reheatNetworkLayout(runtime);
        runtime.network.setOptions({
          physics: getForceLayoutPhysicsOptions(runtime.nodes.length),
        });
        setLayoutStatus(containerRef.current, 'running');
        runtime.network.startSimulation();
      },
      stopLayout() {
        const runtime = runtimeRef.current;
        if (!runtime) return;
        manualLayoutRunningRef.current = false;
        if (stabilizationTimerRef.current !== null) {
          window.clearTimeout(stabilizationTimerRef.current);
          stabilizationTimerRef.current = null;
        }
        // Terminating the transport is what freezes a worker layout: the engine
        // is rebuilt from the current coordinates on the next start.
        stopWorkerLayout();
        runtime.network.stopSimulation();
        runtime.network.setOptions({ physics: false });
        setLayoutStatus(containerRef.current, 'settled');
      },
      setLayout(nextLayout: MaterialsHypergraphVisLayout) {
        applyLayoutToRuntime(nextLayout, true);
      },
    }),
    [],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    hasDrawnOnceRef.current = false;
    manualLayoutRunningRef.current = false;
    cameraTouchedRef.current = false;

    const currentLayout = layoutRef.current;
    const currentGraph = graphRef.current;
    const currentTheme = themeRef.current;
    // No coordinates are known yet, so every node is seeded deterministically.
    const nodes = new DataSet<MaterialsHypergraphVisNodeRecord>(
      buildRuntimeNodeRecords(currentGraph, currentLayout, {}, currentTheme),
    );
    const edges = new DataSet<MaterialsHypergraphVisEdgeRecord>(
      buildRuntimeEdges(currentGraph.edges),
    );
    const network = new Network(
      container,
      {
        nodes,
        edges,
      },
      buildOptions(
        currentTheme,
        currentGraph.nodes.length,
        currentGraph.edges.length,
        currentLayout,
        showEdgeArrowsRef.current,
        layoutEngineRef.current,
      ),
    );
    let resizeObserver: ResizeObserver | null = null;

    const updateSelection = (selection: SelectionState) => {
      selectionStateRef.current = selection;
      syncSelectionCallbacks(selection, onSelectEntityIdRef.current, onSelectRelationIdRef.current);
    };

    dataRevisionRef.current = 1;
    pendingFitRevisionRef.current = 1;
    setLayoutStatus(container, currentLayout === 'hierarchical' ? 'settled' : 'running');

    network.on('startStabilizing', () => {
      setLayoutStatus(container, 'running');
      if (manualLayoutRunningRef.current) {
        return;
      }
      if (hasDrawnOnceRef.current) {
        network.stopSimulation();
      }
      hasDrawnOnceRef.current = true;
    });

    network.on('stabilizationIterationsDone', () => {
      if (manualLayoutRunningRef.current) {
        // A manual layout keeps running: the graph is not settled yet.
        return;
      }
      setLayoutStatus(container, 'settled');
      // The post-stabilization fit used to fire on every run, which stole the
      // camera from a user who had already taken over. It now belongs to the
      // data revision that asked for the relayout, and honours fitIfUntouched.
      if (pendingFitRevisionRef.current === dataRevisionRef.current) {
        pendingFitRevisionRef.current = null;
        fitNetworkIfUntouched(network, { animation: FIT_ANIMATION });
      }
      network.setOptions({ physics: false });
    });

    network.on('stabilized', () => {
      setLayoutStatus(container, 'settled');
      if (manualLayoutRunningRef.current) {
        return;
      }
      clearStabilizationTimer();
      stabilizationTimerRef.current = window.setTimeout(() => {
        stabilizationTimerRef.current = null;
        network.stopSimulation();
        network.setOptions({
          physics: false,
          layout: {
            hierarchical: false,
          },
        });
      }, 1000);
    });

    // Camera ownership. `dragStart` covers panning and node dragging; `zoom` is
    // only emitted for real wheel/pinch gestures in vis-network
    // (vis-network.esm.js:32608/32614), never for programmatic fits.
    network.on('dragStart', ({ nodes: draggedNodeIds }) => {
      cameraTouchedRef.current = true;
      // `dragStart` also fires for a plain pan, which carries no node ids; only a
      // node drag should switch the cursor to `grabbing`.
      draggingRef.current = Array.isArray(draggedNodeIds) && draggedNodeIds.length > 0;
      syncCanvasCursor();
      // The emphasis is not touched here: it belongs to the selection, and a pan
      // or a node drag does not change what is selected. Clearing it on drag
      // would drop the highlight the moment the user moved the very node they
      // selected.
      // Only a node drag carries ids; a plain pan passes an empty selection
      // (`generateClickEvent(..., emptySelection = true)`, vis-network.esm.js:32433).
      pinWorkerLayoutNode(draggedNodeIds?.[0] ?? null);
    });

    network.on('dragEnd', ({ nodes: draggedNodeIds }) => {
      releaseWorkerLayoutNode(draggedNodeIds?.[0] ?? null);
      draggingRef.current = false;
      syncCanvasCursor();
    });

    network.on('zoom', () => {
      cameraTouchedRef.current = true;
    });

    /**
     * The emphasis follows the *selection*, not the pointer: clicking a node or
     * an edge locks the focus on it, and only a click that clears the selection
     * releases it. That is what makes the highlight stay put while the pointer
     * travels to a neighbour, a label or a control.
     *
     * vis-network's own `selectNode` / `selectEdge` / `deselect*` / `click`
     * handlers above keep `selectionStateRef` in sync; this derives the emphasis
     * root from that single source so the two can never disagree.
     *
     * A selected edge roots at its relation end: an edge always runs between a
     * relation node and an entity, and rooting there keeps the selected line
     * itself inside the highlighted neighbourhood.
     */

    /**
     * Cursor only. The emphasis is driven by the selection, so these listeners
     * exist purely to reflect "what can I do here" in the pointer: `grab` over a
     * draggable node, `pointer` over an edge, default over the background.
     */
    network.on('hoverNode', () => {
      hoveredKindRef.current = 'node';
      syncCanvasCursor();
    });

    network.on('hoverEdge', () => {
      hoveredKindRef.current = 'edge';
      syncCanvasCursor();
    });

    const clearHoveredCursor = () => {
      hoveredKindRef.current = null;
      syncCanvasCursor();
    };
    network.on('blurNode', clearHoveredCursor);
    network.on('blurEdge', clearHoveredCursor);

    /**
     * The emphasis is applied here because this is the one callback in the
     * pipeline whose firing is already proven: it is what draws the graph. The
     * call reads the current selection, compares it to the last applied one, and
     * writes only on a change — so a redraw costs one array read and, at most, one
     * pass over the graph per selection change.
     */
    network.on('afterDrawing', () => {
      applySelectionEmphasis();
    });
    // vis-network has no "pointer left the canvas" event, and a node stays
    // `hover` while the pointer moves onto an overlay above it.
    container.addEventListener('pointerleave', clearHoveredCursor);

    defaultCursorRef.current = container.style.cursor;
    syncCanvasCursor();

    network.on('selectNode', ({ nodes: selectedNodeIds }) => {
      const selectedNodeId = selectedNodeIds[0];
      const selectedNode = selectedNodeId ? getNodeRecord(nodes, selectedNodeId) : null;
      if (!selectedNode) return;

      if (selectedNode.graphRole === 'relation') {
        updateSelection({ entityId: null, relationId: selectedNode.rawId });
        return;
      }

      updateSelection({ entityId: selectedNode.rawId, relationId: null });
    });

    network.on('selectEdge', ({ edges: selectedEdgeIds }) => {
      const selectedEdgeId = selectedEdgeIds[0];
      const selectedEdge = selectedEdgeId ? getEdgeRecord(edges, selectedEdgeId) : null;
      if (!selectedEdge) return;

      updateSelection({ entityId: null, relationId: selectedEdge.relationId });
    });

    network.on('doubleClick', ({ nodes: selectedNodeIds, edges: selectedEdgeIds }) => {
      const selectedNodeId = selectedNodeIds[0];
      if (selectedNodeId) {
        const selectedNode = getNodeRecord(nodes, selectedNodeId);
        if (!selectedNode) return;

        if (selectedNode.graphRole === 'relation') {
          onActivateEntityIdRef.current?.(null);
          onActivateRelationIdRef.current?.(selectedNode.rawId);
          return;
        }

        onActivateRelationIdRef.current?.(null);
        onActivateEntityIdRef.current?.(selectedNode.rawId);
        return;
      }

      const selectedEdgeId = selectedEdgeIds[0];
      if (selectedEdgeId) {
        const selectedEdge = getEdgeRecord(edges, selectedEdgeId);
        if (!selectedEdge) return;

        onActivateEntityIdRef.current?.(null);
        onActivateRelationIdRef.current?.(selectedEdge.relationId);
      }
    });

    network.on('deselectNode', () => {
      updateSelection({ entityId: null, relationId: null });
    });

    network.on('deselectEdge', () => {
      updateSelection({ entityId: null, relationId: null });
    });

    // Clicking the background is what releases the emphasis; vis-network clears
    // the selection first, so an empty payload means "nothing focused".
    network.on('click', ({ nodes: selectedNodeIds, edges: selectedEdgeIds }) => {
      if (selectedNodeIds.length === 0 && selectedEdgeIds.length === 0) {
        updateSelection({ entityId: null, relationId: null });
      }
    });

    network.on('oncontext', ({ event, pointer }: { event: Event; pointer: VisPointer }) => {
      event.preventDefault();

      const nodeId = network.getNodeAt(pointer.DOM);
      const edgeId = network.getEdgeAt(pointer.DOM);

      if (typeof nodeId === 'string') {
        const selectedNode = getNodeRecord(nodes, nodeId);
        if (!selectedNode) return;

        network.selectNodes([nodeId]);

        if (selectedNode.graphRole === 'relation') {
          updateSelection({ entityId: null, relationId: selectedNode.rawId });
          onContextEntityRef.current?.({
            target: 'relation',
            relationId: selectedNode.rawId,
            x: pointer.DOM.x,
            y: pointer.DOM.y,
          });
          return;
        }

        updateSelection({ entityId: selectedNode.rawId, relationId: null });
        onContextEntityRef.current?.({
          target: 'entity',
          entityId: selectedNode.rawId,
          x: pointer.DOM.x,
          y: pointer.DOM.y,
        });
        return;
      }

      if (typeof edgeId === 'string') {
        const selectedEdge = getEdgeRecord(edges, edgeId);
        if (!selectedEdge) return;

        network.selectEdges([edgeId]);
        updateSelection({ entityId: null, relationId: selectedEdge.relationId });
        onContextEntityRef.current?.({
          target: 'membership',
          relationId: selectedEdge.relationId,
          entityId: selectedEdge.entityId,
          x: pointer.DOM.x,
          y: pointer.DOM.y,
        });
        return;
      }

      clearNetworkSelection(network);
      updateSelection({ entityId: null, relationId: null });
      onContextEntityRef.current?.({
        target: 'canvas',
        x: pointer.DOM.x,
        y: pointer.DOM.y,
      });
    });

    runtimeRef.current = { network, nodes, edges };
    publishLayoutEngineStatus();

    if (layoutEngineRef.current === 'worker' && currentLayout === 'forceAtlas2') {
      // The transport is built lazily, so a canvas that never asks for the worker
      // engine never constructs one.
      startWorkerLayout();
    }

    scheduleInitialDraw();

    resizeObserver = new ResizeObserver(() => {
      scheduleResizeDraw();
    });
    resizeObserver.observe(container);

    return () => {
      clearStabilizationTimer();
      clearInitialDrawFrame();
      clearLayoutFitTimer();
      clearResizeFrame();
      stopWorkerLayout();
      container.removeEventListener('pointerleave', clearHoveredCursor);
      container.style.cursor = defaultCursorRef.current;
      resizeObserver?.disconnect();
      network.destroy();
      runtimeRef.current = null;
      delete container.dataset[LAYOUT_STATUS_DATASET_KEY];
      delete container.dataset[LAYOUT_ENGINE_DATASET_KEY];
    };
  }, []);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    // `graph` is deliberately not a dependency: it used to re-run this effect on
    // every theme switch, resize and data refresh, firing a 240ms `fit` that
    // interrupted stabilization and stole the user's camera. The latest graph is
    // read through `graphRef` instead.
    const focusNodeId = resolveFocusNodeId(graphRef.current, focusEntityId, focusRelationId);
    if (!focusNodeId || !runtime.nodes.get(focusNodeId)) return;

    // A changed focus prop is explicit navigation requested by the host, so it
    // is not gated by fitIfUntouched; only the automatic fits are.
    focusNetworkNode(runtime.network, focusNodeId);
  }, [focusEntityId, focusRelationId]);

  return <div ref={containerRef} className={className} style={toContainerStyle(style)} />;
});
