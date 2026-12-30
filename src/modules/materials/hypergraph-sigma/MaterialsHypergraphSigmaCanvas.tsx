import Graph from 'graphology';
import { forwardRef, useEffect, useImperativeHandle, useRef, type CSSProperties } from 'react';
import Sigma from 'sigma';

import {
  HYPERGRAPH_CANVAS_BACKGROUND,
  HYPERGRAPH_LABEL_COLOR,
} from '../hypergraph-vis/colorContrast';
import {
  initialGraphPosition,
  positionNewGraphNode,
  type GraphPosition,
} from '../hypergraph-vis/graphSeeding';
import { computeHoverDepths, emphasisTierForDepth } from '../hypergraph-vis/hoverEmphasis';
import type {
  GraphLayoutLinkInput,
  GraphLayoutNodeInput,
  GraphLayoutWorkerRequest,
} from '../hypergraph-vis/layoutProtocol';
import type { GraphLayoutTransport } from '../hypergraph-vis/layoutTransport';
import type {
  MaterialsHypergraphVisCanvasHandle,
  MaterialsHypergraphVisCanvasProps,
  MaterialsHypergraphVisGraph,
  MaterialsHypergraphVisLayout,
  MaterialsHypergraphVisTheme,
} from '../hypergraph-vis/types';
import { createSigmaPhysicsTransport } from './sigmaPhysicsTransport';
import { createHypergraphSigmaPrimitives } from './sigmaPrimitives';
import {
  SIGMA_EDGE_OPACITY,
  buildSigmaNodeAttributes,
  computeEdgeCurvatures,
  computeHierarchicalPositions,
  computeNodeRadiusBand,
  resolveSigmaEdgePalette,
  truncateSigmaEdgeLabel,
  type SigmaGraphEdgeAttributes,
  type SigmaGraphNodeAttributes,
} from './sigmaStyling';

type CustomNodeState = {
  isSelected: boolean;
  emphasisTier: string;
};

type CustomEdgeState = {
  isSelected: boolean;
  emphasisTier: string;
};

type GraphAttributes = Record<string, unknown>;

type SigmaPrimitivesSpec = ReturnType<typeof createHypergraphSigmaPrimitives>;

type SigmaGraphInstance = Graph<
  SigmaGraphNodeAttributes,
  SigmaGraphEdgeAttributes,
  GraphAttributes
>;

type Runtime = {
  graph: SigmaGraphInstance;
  sigma: Sigma<
    SigmaGraphNodeAttributes,
    SigmaGraphEdgeAttributes,
    GraphAttributes,
    CustomNodeState,
    CustomEdgeState,
    Record<string, never>,
    SigmaPrimitivesSpec
  >;
};

type PhysicsState = {
  transport: GraphLayoutTransport;
  nodeIds: string[];
  nodeIndexById: Map<string, number>;
  pendingRevision: number;
  draggedNodeId: string | null;
};

const FIT_DURATION_MS = 240;
const ZOOM_DURATION_MS = 160;
const MIN_CAMERA_RATIO = 1 / 8;
const MAX_CAMERA_RATIO = 32;
const GRAPH_FONT_FAMILY =
  "ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

function toContainerStyle(style?: CSSProperties): CSSProperties {
  return {
    width: '100%',
    height: '100%',
    minWidth: 0,
    minHeight: 0,
    ...style,
  };
}

function buildSigmaStyles(theme: MaterialsHypergraphVisTheme, showEdgeArrows: boolean) {
  const isDark = theme === 'dark';
  const labelColor = HYPERGRAPH_LABEL_COLOR[theme];
  const relationLabelColor = isDark ? '#94A3B8' : '#64748B';
  const edgeLabelColor = isDark ? '#94A3B8' : '#64748B';
  const entityLabelBg = isDark ? 'rgba(2, 6, 23, 0.72)' : 'rgba(248, 250, 252, 0.84)';
  const relationLabelBg = isDark ? 'rgba(15, 23, 42, 0.84)' : 'rgba(241, 245, 249, 0.9)';
  const backdropColor = isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.96)';
  const backdropBorder = isDark ? 'rgba(148, 163, 184, 0.34)' : 'rgba(15, 23, 42, 0.16)';
  const baseEdgeOpacity = SIGMA_EDGE_OPACITY[theme];

  return {
    stage: {
      cursor: (graphState: { isDragging: boolean }) =>
        graphState.isDragging ? 'grabbing' : 'default',
    },
    nodes: [
      {
        x: { attribute: 'x' },
        y: { attribute: 'y' },
        size: { attribute: 'size', defaultValue: 14 },
        shape: { attribute: 'shape', defaultValue: 'circle' },
        color: { attribute: 'color', defaultValue: '#3B82F6' },
        borderColor: { attribute: 'borderColor', defaultValue: '#334155' },
        borderWidth: { attribute: 'borderWidth', defaultValue: 1.8 },
        label: { attribute: 'label' },
        labelPosition: 'below' as const,
        labelColor,
        labelSize: 11.5,
        labelFont: GRAPH_FONT_FAMILY,
        labelBackgroundColor: entityLabelBg,
        labelBackgroundPadding: 2,
        opacity: 1,
        depth: 'nodes' as const,
        zIndex: 2,
        cursor: 'grab',
        backdropVisibility: 'hidden' as const,
        backdropColor,
        backdropBorderColor: backdropBorder,
        backdropBorderWidth: 1,
        backdropCornerRadius: 6,
        backdropPadding: 5,
        backdropShadowColor: isDark ? 'rgba(0, 0, 0, 0.45)' : 'rgba(15, 23, 42, 0.14)',
        backdropShadowBlur: 10,
      },
      {
        matchData: 'graphRole',
        cases: {
          relation: {
            labelSize: 10,
            labelColor: relationLabelColor,
            labelBackgroundColor: relationLabelBg,
            labelBackgroundPadding: 3,
            zIndex: 1,
          },
        },
      },
      {
        matchState: 'emphasisTier' as const,
        cases: {
          focus: {
            opacity: 1,
            depth: 'topNodes' as const,
            zIndex: 20,
            labelColor,
            labelVisibility: 'visible' as const,
          },
          neighbour: {
            opacity: 0.6,
            depth: 'topNodes' as const,
            zIndex: 10,
          },
          muted: {
            opacity: 0.05,
            labelVisibility: 'hidden' as const,
            zIndex: 0,
          },
        },
      },
      {
        matchState: 'isHovered' as const,
        cases: {
          true: {
            color: { attribute: 'hoverFill', defaultValue: '#60A5FA' },
            borderColor: { attribute: 'hoverBorder', defaultValue: labelColor },
            labelColor,
            labelSize: 12,
            depth: 'topNodes' as const,
            zIndex: 25,
            labelVisibility: 'visible' as const,
            backdropVisibility: 'visible' as const,
          },
        },
      },
      {
        matchState: 'isSelected' as const,
        cases: {
          true: {
            color: { attribute: 'selectedFill', defaultValue: '#60A5FA' },
            borderColor: { attribute: 'selectedBorder', defaultValue: labelColor },
            borderWidth: { attribute: 'borderWidthSelected', defaultValue: 3.2 },
            labelColor,
            labelSize: 12,
            opacity: 1,
            depth: 'topNodes' as const,
            zIndex: 30,
            labelVisibility: 'visible' as const,
            backdropVisibility: 'visible' as const,
          },
        },
      },
    ],
    edges: [
      {
        path: 'visContinuous',
        curvature: { attribute: 'curvature', defaultValue: 0 },
        size: { attribute: 'size', defaultValue: 1.8 },
        color: { attribute: 'color', defaultValue: '#64748B' },
        label: { attribute: 'label' },
        labelColor: edgeLabelColor,
        labelSize: 9.5,
        labelFont: GRAPH_FONT_FAMILY,
        opacity: baseEdgeOpacity,
        head: showEdgeArrows ? 'arrow' : 'none',
        depth: 'edges' as const,
        zIndex: 1,
        cursor: 'pointer',
      },
      {
        matchState: 'emphasisTier' as const,
        cases: {
          focus: {
            opacity: Math.min(1, baseEdgeOpacity + 0.15),
            depth: 'topEdges' as const,
            zIndex: 15,
          },
          muted: {
            opacity: 0.03,
            labelVisibility: 'hidden' as const,
            zIndex: 0,
          },
        },
      },
      {
        matchState: 'isHovered' as const,
        cases: {
          true: {
            color: { attribute: 'hoverColor', defaultValue: labelColor },
            depth: 'topEdges' as const,
            zIndex: 20,
            labelVisibility: 'visible' as const,
          },
        },
      },
      {
        matchState: 'isSelected' as const,
        cases: {
          true: {
            color: { attribute: 'selectedColor', defaultValue: labelColor },
            opacity: 1,
            depth: 'topEdges' as const,
            zIndex: 25,
            labelVisibility: 'visible' as const,
          },
        },
      },
    ],
  };
}

const adjacencyCache = new WeakMap<MaterialsHypergraphVisGraph, Map<string, string[]>>();

function getAdjacencyMap(graph: MaterialsHypergraphVisGraph): Map<string, string[]> {
  const cached = adjacencyCache.get(graph);
  if (cached) return cached;

  const sets = new Map<string, Set<string>>();
  const connect = (from: string, to: string) => {
    const bucket = sets.get(from);
    if (bucket) bucket.add(to);
    else sets.set(from, new Set([to]));
  };
  for (const edge of graph.edges) {
    connect(edge.from, edge.to);
    connect(edge.to, edge.from);
  }

  const adjacency = new Map<string, string[]>();
  for (const [nodeId, neighbours] of sets) {
    adjacency.set(nodeId, Array.from(neighbours));
  }
  adjacencyCache.set(graph, adjacency);
  return adjacency;
}

function computeCameraFitState(
  runtime: Runtime,
  nodeIds: readonly string[],
  minRatio: number,
): { x: number; y: number; ratio: number } | null {
  const { graph, sigma } = runtime;
  if (nodeIds.length === 0) return null;

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let validCount = 0;

  for (const id of nodeIds) {
    if (!graph.hasNode(id)) continue;
    const x = graph.getNodeAttribute(id, 'x');
    const y = graph.getNodeAttribute(id, 'y');
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    validCount += 1;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (validCount === 0) return null;

  const centerFramed = sigma.graphToFramedGraph({
    x: (minX + maxX) * 0.5,
    y: (minY + maxY) * 0.5,
  });
  const dims = sigma.getDimensions();
  const availW = Math.max(96, dims.width - 96);
  const availH = Math.max(96, dims.height - 96);
  const spanX = Math.max(1, maxX - minX + 96);
  const spanY = Math.max(1, maxY - minY + 96);
  const rawRatio = Math.max(spanX / availW, spanY / availH);
  const ratio = Math.max(minRatio, Math.min(MAX_CAMERA_RATIO, rawRatio));

  return { x: centerFramed.x, y: centerFramed.y, ratio };
}

function captureSigmaPng(
  runtime: Runtime,
  container: HTMLElement,
  theme: MaterialsHypergraphVisTheme,
): string | null {
  // Trigger synchronous WebGL render so `stageCanvas` holds the live frame buffer.
  runtime.sigma.refresh();
  const stageCanvas = runtime.sigma.getStageCanvas();
  if (stageCanvas.width <= 0 || stageCanvas.height <= 0) return null;

  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = stageCanvas.width;
  exportCanvas.height = stageCanvas.height;
  const context = exportCanvas.getContext('2d');
  if (!context) return null;

  const computedBg = window.getComputedStyle(container).backgroundColor;
  const isTransparent =
    !computedBg || computedBg === 'transparent' || computedBg === 'rgba(0, 0, 0, 0)';
  context.fillStyle = isTransparent ? HYPERGRAPH_CANVAS_BACKGROUND[theme] : computedBg;
  context.fillRect(0, 0, exportCanvas.width, exportCanvas.height);

  for (const canvas of Array.from(container.querySelectorAll('canvas'))) {
    if (canvas.width > 0 && canvas.height > 0) {
      context.drawImage(canvas, 0, 0, exportCanvas.width, exportCanvas.height);
    }
  }
  return exportCanvas.toDataURL('image/png');
}

function downloadPngUrl(dataUrl: string, fileName: string) {
  const anchor = document.createElement('a');
  anchor.href = dataUrl;
  anchor.download = fileName;
  anchor.click();
}

function syncGraphTopologyAndAttributes(
  graph: SigmaGraphInstance,
  nextData: MaterialsHypergraphVisGraph,
  layout: MaterialsHypergraphVisLayout,
  theme: MaterialsHypergraphVisTheme,
): { hasTopologyChanged: boolean; hasDistinctEdgeLabels: boolean } {
  const nextNodeIds = new Set(nextData.nodes.map((node) => node.id));
  const nextEdgeIds = new Set(nextData.edges.map((edge) => edge.id));
  let hasTopologyChanged = false;

  for (const existingEdge of graph.edges()) {
    if (!nextEdgeIds.has(existingEdge)) {
      graph.dropEdge(existingEdge);
      hasTopologyChanged = true;
    }
  }
  for (const existingNode of graph.nodes()) {
    if (!nextNodeIds.has(existingNode)) {
      graph.dropNode(existingNode);
      hasTopologyChanged = true;
    }
  }

  const hasExistingNodes = graph.order > 0;
  const knownPositions = new Map<string, GraphPosition>();
  if (hasExistingNodes) {
    graph.forEachNode((nodeId, attrs) => {
      knownPositions.set(nodeId, { x: attrs.x, y: attrs.y });
    });
  }

  let hasNewNodesNeedingNeighbors = false;
  if (hasExistingNodes && layout !== 'hierarchical') {
    for (const node of nextData.nodes) {
      if (!knownPositions.has(node.id)) {
        hasNewNodesNeedingNeighbors = true;
        break;
      }
    }
  }

  const adjacency = hasNewNodesNeedingNeighbors ? getAdjacencyMap(nextData) : null;
  const radiusFor = computeNodeRadiusBand(nextData.nodes);
  const hierarchyCoords = layout === 'hierarchical' ? computeHierarchicalPositions(nextData) : null;

  for (const node of nextData.nodes) {
    const radius = radiusFor(node);
    const existingPos = knownPositions.get(node.id);
    const position = hierarchyCoords
      ? (hierarchyCoords.get(node.id) ?? { x: 0, y: 0 })
      : (existingPos ??
        (() => {
          if (!adjacency) {
            return initialGraphPosition(node.id, nextData.nodes.length);
          }
          const neighbourCoords: GraphPosition[] = [];
          for (const neighbourId of adjacency.get(node.id) ?? []) {
            const coord = knownPositions.get(neighbourId);
            if (coord) neighbourCoords.push(coord);
          }
          return positionNewGraphNode(
            initialGraphPosition(node.id, nextData.nodes.length),
            neighbourCoords,
          );
        })());

    const attrs = buildSigmaNodeAttributes(node, position, radius, theme);
    if (graph.hasNode(node.id)) {
      graph.replaceNodeAttributes(node.id, attrs);
    } else {
      graph.addNode(node.id, attrs);
      if (hasNewNodesNeedingNeighbors) {
        knownPositions.set(node.id, position);
      }
      hasTopologyChanged = true;
    }
  }

  const rawLabelByNodeId = new Map<string, string>();
  for (const node of nextData.nodes) {
    rawLabelByNodeId.set(node.id, node.label.trim());
  }

  let hasDistinctEdgeLabels = false;
  const curvatures = computeEdgeCurvatures(nextData.edges);
  for (const edge of nextData.edges) {
    if (!graph.hasNode(edge.from) || !graph.hasNode(edge.to)) continue;
    const palette = resolveSigmaEdgePalette(edge, theme);
    const trimmedEdgeLabel = edge.label?.trim() ?? '';
    const isRedundantHyperedgeSpoke =
      trimmedEdgeLabel.length > 0 &&
      (trimmedEdgeLabel === rawLabelByNodeId.get(edge.from) ||
        trimmedEdgeLabel === rawLabelByNodeId.get(edge.to));
    const resolvedEdgeLabel =
      nextData.edgeLabelsHidden || isRedundantHyperedgeSpoke
        ? ''
        : truncateSigmaEdgeLabel(trimmedEdgeLabel);
    if (resolvedEdgeLabel.length > 0) {
      hasDistinctEdgeLabels = true;
    }

    const edgeAttrs: SigmaGraphEdgeAttributes = {
      size: Math.max(1.85, Math.min(3.8, edge.width * 1.18)),
      label: resolvedEdgeLabel,
      relationId: edge.relationId,
      entityId: edge.entityId,
      color: palette.color,
      hoverColor: palette.hoverColor,
      selectedColor: palette.selectedColor,
      curvature: curvatures?.get(edge.id) ?? 0,
    };
    if (graph.hasEdge(edge.id)) {
      graph.replaceEdgeAttributes(edge.id, edgeAttrs);
    } else {
      graph.addDirectedEdgeWithKey(edge.id, edge.from, edge.to, edgeAttrs);
      hasTopologyChanged = true;
    }
  }

  return { hasTopologyChanged, hasDistinctEdgeLabels };
}

export const MaterialsHypergraphSigmaCanvas = forwardRef<
  MaterialsHypergraphVisCanvasHandle,
  MaterialsHypergraphVisCanvasProps
>(function MaterialsHypergraphSigmaCanvas(
  {
    graph,
    theme = 'light',
    layout = 'forceAtlas2',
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
  const physicsRef = useRef<PhysicsState | null>(null);
  const graphPropRef = useRef(graph);
  const themeRef = useRef(theme);
  const layoutRef = useRef(layout);
  const arrowsRef = useRef(showEdgeArrows);
  const emphasisEnabledRef = useRef(showHoverEmphasis);
  const cameraTouchedRef = useRef(false);
  const pendingAutoFitRef = useRef(true);
  const selectedKeyRef = useRef<{ kind: 'node' | 'edge'; id: string } | null>(null);
  const hasActiveEmphasisRef = useRef(false);
  const suppressStageClickUntilRef = useRef(0);

  const callbacksRef = useRef({
    onSelectEntityId,
    onSelectRelationId,
    onActivateEntityId,
    onActivateRelationId,
    onContextEntity,
    onCanvasAction,
    onLayoutChange,
  });
  useEffect(() => {
    callbacksRef.current = {
      onSelectEntityId,
      onSelectRelationId,
      onActivateEntityId,
      onActivateRelationId,
      onContextEntity,
      onCanvasAction,
      onLayoutChange,
    };
  });

  const setContainerAttributes = (layoutState?: 'running' | 'settled', engineMode?: string) => {
    const el = containerRef.current;
    if (!el) return;
    el.dataset.graphRenderer = 'sigma';
    if (layoutState) el.dataset.graphLayout = layoutState;
    if (engineMode) el.dataset.graphLayoutEngine = engineMode;
  };

  const fitCamera = (animate: boolean, minRatio: number, targetNodeIds?: readonly string[]) => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    const ids = targetNodeIds ?? runtime.graph.nodes();
    const fitState = computeCameraFitState(runtime, ids, minRatio);
    if (!fitState) return;
    if (animate) {
      void runtime.sigma.getCamera().animate(fitState, { duration: FIT_DURATION_MS });
    } else {
      runtime.sigma.getCamera().setState(fitState);
    }
  };

  const applySelectionAndEmphasis = (selection: { kind: 'node' | 'edge'; id: string } | null) => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    selectedKeyRef.current = selection;

    const { graph: g, sigma } = runtime;
    const allNodes = g.nodes();
    const allEdges = g.edges();

    if (!selection) {
      if (!hasActiveEmphasisRef.current) return;
      hasActiveEmphasisRef.current = false;
      sigma.setNodesState(allNodes, { isSelected: false, emphasisTier: 'none' });
      sigma.setEdgesState(allEdges, { isSelected: false, emphasisTier: 'none' });
      return;
    }

    hasActiveEmphasisRef.current = true;
    const rootNodeId =
      selection.kind === 'node'
        ? selection.id
        : g.hasEdge(selection.id)
          ? g.source(selection.id)
          : null;

    if (!emphasisEnabledRef.current || !rootNodeId || !g.hasNode(rootNodeId)) {
      sigma.setNodesState(allNodes, { isSelected: false, emphasisTier: 'none' });
      sigma.setEdgesState(allEdges, { isSelected: false, emphasisTier: 'none' });
      if (selection.kind === 'node' && g.hasNode(selection.id)) {
        sigma.setNodeState(selection.id, { isSelected: true });
      } else if (selection.kind === 'edge' && g.hasEdge(selection.id)) {
        sigma.setEdgeState(selection.id, { isSelected: true });
      }
      return;
    }

    const adjacency = getAdjacencyMap(graphPropRef.current);
    const depths = computeHoverDepths(adjacency, rootNodeId);
    const focusNodes: string[] = [];
    const neighbourNodes: string[] = [];
    const mutedNodes: string[] = [];
    const mutedSet = new Set<string>();

    for (const nodeId of allNodes) {
      const tier = emphasisTierForDepth(depths.get(nodeId));
      if (tier === 'focus') focusNodes.push(nodeId);
      else if (tier === 'neighbour') neighbourNodes.push(nodeId);
      else {
        mutedNodes.push(nodeId);
        mutedSet.add(nodeId);
      }
    }

    if (focusNodes.length > 0) {
      sigma.setNodesState(focusNodes, { isSelected: false, emphasisTier: 'focus' });
    }
    if (neighbourNodes.length > 0) {
      sigma.setNodesState(neighbourNodes, { isSelected: false, emphasisTier: 'neighbour' });
    }
    if (mutedNodes.length > 0) {
      sigma.setNodesState(mutedNodes, { isSelected: false, emphasisTier: 'muted' });
    }

    const focusEdges: string[] = [];
    const mutedEdges: string[] = [];
    for (const edgeId of allEdges) {
      const src = g.source(edgeId);
      const tgt = g.target(edgeId);
      if (mutedSet.has(src) || mutedSet.has(tgt)) mutedEdges.push(edgeId);
      else focusEdges.push(edgeId);
    }

    if (focusEdges.length > 0) {
      sigma.setEdgesState(focusEdges, { isSelected: false, emphasisTier: 'focus' });
    }
    if (mutedEdges.length > 0) {
      sigma.setEdgesState(mutedEdges, { isSelected: false, emphasisTier: 'muted' });
    }

    if (selection.kind === 'node' && g.hasNode(selection.id)) {
      sigma.setNodeState(selection.id, { isSelected: true, emphasisTier: 'focus' });
    } else if (selection.kind === 'edge' && g.hasEdge(selection.id)) {
      sigma.setEdgeState(selection.id, { isSelected: true, emphasisTier: 'focus' });
    }
  };

  const emitSelectionCallbacks = (entityId: string | null, relationId: string | null) => {
    callbacksRef.current.onSelectEntityId?.(entityId);
    callbacksRef.current.onSelectRelationId?.(relationId);
  };

  const stopPhysics = () => {
    if (!physicsRef.current) return;
    physicsRef.current.transport.terminate();
    physicsRef.current = null;
  };

  const applyPositionFrame = (
    state: PhysicsState,
    revision: number,
    positions: Float32Array,
    settled: boolean,
  ) => {
    const runtime = runtimeRef.current;
    if (!runtime || revision !== state.pendingRevision) return;

    const indexById = state.nodeIndexById;
    runtime.graph.updateEachNodeAttributes(
      (nodeId, attrs) => {
        if (nodeId === state.draggedNodeId) return attrs;
        const idx = indexById.get(nodeId);
        if (idx === undefined) return attrs;
        attrs.x = positions[idx * 2] ?? attrs.x;
        attrs.y = positions[idx * 2 + 1] ?? attrs.y;
        return attrs;
      },
      { attributes: ['x', 'y'] },
    );

    if (!settled) return;
    setContainerAttributes('settled');
    if (pendingAutoFitRef.current && !cameraTouchedRef.current) {
      pendingAutoFitRef.current = false;
      fitCamera(true, 1);
    }
  };

  const startOrUpdatePhysics = (forceFresh: boolean) => {
    const runtime = runtimeRef.current;
    if (!runtime || layoutRef.current !== 'forceAtlas2') return;

    if (forceFresh) stopPhysics();

    let state = physicsRef.current;
    const isNew = state === null;
    if (!state) {
      const created: PhysicsState = {
        transport: null as unknown as GraphLayoutTransport,
        nodeIds: [],
        nodeIndexById: new Map(),
        pendingRevision: 0,
        draggedNodeId: null,
      };
      created.transport = createSigmaPhysicsTransport(
        (rev, pos, settled) => applyPositionFrame(created, rev, pos, settled),
        (fallbackMode) => setContainerAttributes(undefined, fallbackMode),
      );
      state = created;
      physicsRef.current = state;
    }

    const nodeIds = runtime.graph.nodes();
    const nodes: GraphLayoutNodeInput[] = nodeIds.map((id) => ({
      id,
      x: runtime.graph.getNodeAttribute(id, 'x'),
      y: runtime.graph.getNodeAttribute(id, 'y'),
    }));
    const links: GraphLayoutLinkInput[] = runtime.graph.edges().map((edgeId) => ({
      source: runtime.graph.source(edgeId),
      target: runtime.graph.target(edgeId),
    }));

    state.nodeIds = nodeIds;
    const nextIndexById = new Map<string, number>();
    for (let idx = 0; idx < nodeIds.length; idx += 1) {
      const id = nodeIds[idx];
      if (id) nextIndexById.set(id, idx);
    }
    state.nodeIndexById = nextIndexById;
    state.pendingRevision += 1;
    const request: GraphLayoutWorkerRequest = isNew
      ? {
          type: 'initialize',
          revision: state.pendingRevision,
          nodes,
          links,
          reduceMotion:
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        }
      : {
          type: 'update',
          revision: state.pendingRevision,
          nodes,
          links,
        };

    setContainerAttributes('running', state.transport.mode);
    state.transport.post(request);
  };

  useImperativeHandle(
    ref,
    () => ({
      zoomIn() {
        void runtimeRef.current?.sigma
          .getCamera()
          .zoomIn({ duration: ZOOM_DURATION_MS, factor: 1.25 });
      },
      zoomOut() {
        void runtimeRef.current?.sigma
          .getCamera()
          .zoomOut({ duration: ZOOM_DURATION_MS, factor: 1.25 });
      },
      fitView() {
        fitCamera(true, MIN_CAMERA_RATIO);
      },
      clearSelection() {
        applySelectionAndEmphasis(null);
        emitSelectionCallbacks(null, null);
      },
      focusEntity(entityId: string) {
        const runtime = runtimeRef.current;
        if (!runtime || !runtime.graph.hasNode(entityId)) return;
        applySelectionAndEmphasis({ kind: 'node', id: entityId });
        fitCamera(true, 1, [entityId]);
      },
      focusRelation(relationId: string) {
        const runtime = runtimeRef.current;
        const nodeId = `rel:${relationId}`;
        if (!runtime || !runtime.graph.hasNode(nodeId)) return;
        applySelectionAndEmphasis({ kind: 'node', id: nodeId });
        fitCamera(true, 1, [nodeId]);
      },
      capturePng() {
        const runtime = runtimeRef.current;
        const container = containerRef.current;
        if (!runtime || !container) return null;
        return captureSigmaPng(runtime, container, themeRef.current);
      },
      downloadPng(fileName = 'materials-hypergraph-sigma.png') {
        const runtime = runtimeRef.current;
        const container = containerRef.current;
        if (!runtime || !container) return null;
        const dataUrl = captureSigmaPng(runtime, container, themeRef.current);
        if (!dataUrl) return null;
        downloadPngUrl(dataUrl, fileName);
        callbacksRef.current.onCanvasAction?.({ type: 'screenshot', dataUrl });
        return dataUrl;
      },
      async enterFullscreen() {
        await containerRef.current?.requestFullscreen?.();
      },
      async exitFullscreen() {
        if (document.fullscreenElement) await document.exitFullscreen?.();
      },
      async toggleFullscreen() {
        const el = containerRef.current;
        if (!el) return;
        if (document.fullscreenElement) await document.exitFullscreen?.();
        else await el.requestFullscreen?.();
      },
      startLayout() {
        if (layoutRef.current === 'hierarchical') return;
        startOrUpdatePhysics(false);
      },
      stopLayout() {
        stopPhysics();
        setContainerAttributes('settled');
      },
      setLayout(nextLayout: MaterialsHypergraphVisLayout) {
        const runtime = runtimeRef.current;
        layoutRef.current = nextLayout;
        if (!runtime) return;
        stopPhysics();
        syncGraphTopologyAndAttributes(
          runtime.graph,
          graphPropRef.current,
          nextLayout,
          themeRef.current,
        );
        if (nextLayout === 'forceAtlas2') {
          startOrUpdatePhysics(true);
        } else {
          setContainerAttributes('settled');
        }
        fitCamera(true, MIN_CAMERA_RATIO);
        callbacksRef.current.onLayoutChange?.(nextLayout);
        callbacksRef.current.onCanvasAction?.({ type: 'layout-change', layout: nextLayout });
      },
    }),
    [],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    cameraTouchedRef.current = false;
    pendingAutoFitRef.current = true;

    const g: SigmaGraphInstance = new Graph({ multi: true, type: 'directed' });
    const initialSync = syncGraphTopologyAndAttributes(
      g,
      graphPropRef.current,
      layoutRef.current,
      themeRef.current,
    );

    const sigma = new Sigma(g, container, {
      primitives: createHypergraphSigmaPrimitives(),
      customNodeState: { isSelected: false, emphasisTier: 'none' },
      customEdgeState: { isSelected: false, emphasisTier: 'none' },
      styles: buildSigmaStyles(themeRef.current, arrowsRef.current),
      settings: {
        autoRescale: false,
        enableNodeDrag: true,
        enableEdgeEvents: true,
        nodeLabelEvents: false,
        edgeLabelEvents: false,
        nodePickingPadding: 3,
        edgePickingPadding: 6,
        minCameraRatio: MIN_CAMERA_RATIO,
        maxCameraRatio: MAX_CAMERA_RATIO,
        minNodeSize: 2.2,
        minEdgeThickness: 0.72,
        zoomToSizeRatioFunction: (ratio: number) => ratio ** 0.82,
        hideEdgesOnMove: false,
        hideLabelsOnMove: false,
        renderLabels: true,
        renderEdgeLabels: initialSync.hasDistinctEdgeLabels,
        labelDensity: 0.14,
        labelGridCellSize: 108,
        labelRenderedSizeThreshold: 5.2,
        zoomDuration: ZOOM_DURATION_MS,
        inertiaDuration: 160,
        stagePadding: 36,
        setNodeDragPosition: (nodeId, pos) => {
          if (!g.hasNode(nodeId)) return;
          g.setNodeAttribute(nodeId, 'x', pos.x);
          g.setNodeAttribute(nodeId, 'y', pos.y);
          const phys = physicsRef.current;
          if (phys && layoutRef.current === 'forceAtlas2') {
            setContainerAttributes('running');
            phys.transport.post({
              type: 'pin',
              revision: phys.pendingRevision,
              id: nodeId,
              x: pos.x,
              y: pos.y,
            });
          }
        },
      },
    });

    runtimeRef.current = { graph: g, sigma };
    fitCamera(false, 1);

    sigma.on('nodeDragStart', ({ node }) => {
      cameraTouchedRef.current = true;
      suppressStageClickUntilRef.current = Date.now() + 200;
      if (layoutRef.current === 'forceAtlas2' && !physicsRef.current) {
        startOrUpdatePhysics(false);
      }
      const phys = physicsRef.current;
      if (phys && g.hasNode(node)) {
        phys.draggedNodeId = node;
        phys.transport.post({
          type: 'pin',
          revision: phys.pendingRevision,
          id: node,
          x: g.getNodeAttribute(node, 'x'),
          y: g.getNodeAttribute(node, 'y'),
        });
      }
    });

    sigma.on('nodeDragEnd', ({ node }) => {
      suppressStageClickUntilRef.current = Date.now() + 180;
      const phys = physicsRef.current;
      if (phys) {
        phys.draggedNodeId = null;
        phys.transport.post({
          type: 'release',
          revision: phys.pendingRevision,
          id: node,
        });
      }
    });

    sigma.on('wheelStage', () => {
      cameraTouchedRef.current = true;
    });
    sigma.on('downStage', () => {
      cameraTouchedRef.current = true;
    });

    sigma.on('clickNode', ({ node }) => {
      if (!g.hasNode(node)) return;
      const attrs = g.getNodeAttributes(node);
      applySelectionAndEmphasis({ kind: 'node', id: node });
      if (attrs.graphRole === 'relation') {
        emitSelectionCallbacks(null, attrs.rawId);
      } else {
        emitSelectionCallbacks(attrs.rawId, null);
      }
    });

    sigma.on('clickEdge', ({ edge }) => {
      if (!g.hasEdge(edge)) return;
      const attrs = g.getEdgeAttributes(edge);
      applySelectionAndEmphasis({ kind: 'edge', id: edge });
      emitSelectionCallbacks(null, attrs.relationId);
    });

    sigma.on('clickStage', () => {
      if (Date.now() < suppressStageClickUntilRef.current) return;
      applySelectionAndEmphasis(null);
      emitSelectionCallbacks(null, null);
    });

    sigma.on('doubleClickNode', ({ node, preventSigmaDefault }) => {
      preventSigmaDefault();
      if (!g.hasNode(node)) return;
      const attrs = g.getNodeAttributes(node);
      if (attrs.graphRole === 'relation') {
        callbacksRef.current.onActivateEntityId?.(null);
        callbacksRef.current.onActivateRelationId?.(attrs.rawId);
      } else {
        callbacksRef.current.onActivateRelationId?.(null);
        callbacksRef.current.onActivateEntityId?.(attrs.rawId);
      }
    });

    sigma.on('doubleClickEdge', ({ edge, preventSigmaDefault }) => {
      preventSigmaDefault();
      if (!g.hasEdge(edge)) return;
      const attrs = g.getEdgeAttributes(edge);
      callbacksRef.current.onActivateEntityId?.(null);
      callbacksRef.current.onActivateRelationId?.(attrs.relationId);
    });

    sigma.on('rightClickNode', ({ node, event }) => {
      event.original.preventDefault();
      if (!g.hasNode(node)) return;
      const attrs = g.getNodeAttributes(node);
      applySelectionAndEmphasis({ kind: 'node', id: node });
      if (attrs.graphRole === 'relation') {
        emitSelectionCallbacks(null, attrs.rawId);
        callbacksRef.current.onContextEntity?.({
          target: 'relation',
          relationId: attrs.rawId,
          x: event.x,
          y: event.y,
        });
      } else {
        emitSelectionCallbacks(attrs.rawId, null);
        callbacksRef.current.onContextEntity?.({
          target: 'entity',
          entityId: attrs.rawId,
          x: event.x,
          y: event.y,
        });
      }
    });

    sigma.on('rightClickEdge', ({ edge, event }) => {
      event.original.preventDefault();
      if (!g.hasEdge(edge)) return;
      const attrs = g.getEdgeAttributes(edge);
      applySelectionAndEmphasis({ kind: 'edge', id: edge });
      emitSelectionCallbacks(null, attrs.relationId);
      callbacksRef.current.onContextEntity?.({
        target: 'membership',
        relationId: attrs.relationId,
        entityId: attrs.entityId,
        x: event.x,
        y: event.y,
      });
    });

    sigma.on('rightClickStage', ({ event }) => {
      event.original.preventDefault();
      applySelectionAndEmphasis(null);
      emitSelectionCallbacks(null, null);
      callbacksRef.current.onContextEntity?.({
        target: 'canvas',
        x: event.x,
        y: event.y,
      });
    });

    if (layoutRef.current === 'forceAtlas2') {
      startOrUpdatePhysics(true);
    } else {
      setContainerAttributes('settled', 'worker');
    }

    return () => {
      stopPhysics();
      sigma.removeAllListeners();
      sigma.kill();
      g.clear();
      runtimeRef.current = null;
      hasActiveEmphasisRef.current = false;
      delete container.dataset.graphRenderer;
      delete container.dataset.graphLayout;
      delete container.dataset.graphLayoutEngine;
    };
  }, []);

  useEffect(() => {
    const runtime = runtimeRef.current;
    const isThemeChanged = themeRef.current !== theme;
    const isArrowsChanged = arrowsRef.current !== showEdgeArrows;
    const isGraphChanged = graphPropRef.current !== graph;

    graphPropRef.current = graph;
    themeRef.current = theme;
    arrowsRef.current = showEdgeArrows;

    if (!runtime) return;

    if (isGraphChanged || isThemeChanged) {
      const { hasTopologyChanged, hasDistinctEdgeLabels } = syncGraphTopologyAndAttributes(
        runtime.graph,
        graph,
        layoutRef.current,
        theme,
      );
      runtime.sigma.setSetting('renderEdgeLabels', hasDistinctEdgeLabels);

      if (hasTopologyChanged) {
        pendingAutoFitRef.current = true;
        if (layoutRef.current === 'forceAtlas2') {
          startOrUpdatePhysics(false);
        } else {
          fitCamera(true, 1);
        }
      }
      applySelectionAndEmphasis(selectedKeyRef.current);
    }

    if (isThemeChanged || isArrowsChanged) {
      runtime.sigma.setStyles(buildSigmaStyles(theme, showEdgeArrows));
    }
  }, [graph, theme, showEdgeArrows]);

  useEffect(() => {
    if (layoutRef.current === layout) return;
    layoutRef.current = layout;
    const runtime = runtimeRef.current;
    if (!runtime) return;

    stopPhysics();
    syncGraphTopologyAndAttributes(runtime.graph, graphPropRef.current, layout, themeRef.current);
    if (layout === 'forceAtlas2') {
      startOrUpdatePhysics(true);
    } else {
      setContainerAttributes('settled');
    }
    fitCamera(true, MIN_CAMERA_RATIO);
  }, [layout]);

  useEffect(() => {
    emphasisEnabledRef.current = showHoverEmphasis;
    applySelectionAndEmphasis(selectedKeyRef.current);
  }, [showHoverEmphasis]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    const targetId = focusRelationId ? `rel:${focusRelationId}` : focusEntityId;
    if (!targetId || !runtime.graph.hasNode(targetId)) return;
    applySelectionAndEmphasis({ kind: 'node', id: targetId });
    fitCamera(true, 1, [targetId]);
  }, [focusEntityId, focusRelationId]);

  return <div ref={containerRef} className={className} style={toContainerStyle(style)} />;
});
