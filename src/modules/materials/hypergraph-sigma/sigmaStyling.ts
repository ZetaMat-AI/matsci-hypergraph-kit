import {
  HYPERGRAPH_LABEL_COLOR,
  mixHexColors,
  parseHexColor,
} from '../hypergraph-vis/colorContrast';
import { fitGraphLabel, estimateGraphLabelWidth } from '../hypergraph-vis/labelFit';
import type {
  MaterialsHypergraphVisEdgeColor,
  MaterialsHypergraphVisEdgeRecord,
  MaterialsHypergraphVisGraph,
  MaterialsHypergraphVisNodeColor,
  MaterialsHypergraphVisNodeRecord,
  MaterialsHypergraphVisTheme,
} from '../hypergraph-vis/types';
import { resolveSigmaNodeShape, type SigmaShapeName } from './sigmaPrimitives';

export const SIGMA_EDGE_OPACITY: Record<MaterialsHypergraphVisTheme, number> = {
  light: 0.9,
  dark: 0.58,
};

const ENTITY_RADIUS_MIN = 13.5;
const ENTITY_RADIUS_MAX = 22.5;
const RELATION_RADIUS_MIN = 9;
const RELATION_RADIUS_MAX = 12.5;
const ENTITY_MAX_LABEL_WIDTH_PX = 148;
const RELATION_MAX_LABEL_WIDTH_PX = 118;
const EDGE_MAX_LABEL_WIDTH_PX = 110;
const TRUNCATE_CACHE_LIMIT = 4096;

const truncatedLabelCache = new Map<string, string>();

export type ResolvedNodePalette = {
  fill: string;
  border: string;
  hoverFill: string;
  hoverBorder: string;
  selectedFill: string;
  selectedBorder: string;
  borderWidth: number;
  borderWidthSelected: number;
};

export type ResolvedEdgePalette = {
  color: string;
  hoverColor: string;
  selectedColor: string;
};

export type SigmaGraphNodeAttributes = {
  x: number;
  y: number;
  size: number;
  label: string;
  rawId: string;
  graphRole: 'entity' | 'relation';
  kind: string;
  shape: SigmaShapeName;
  color: string;
  borderColor: string;
  hoverFill: string;
  hoverBorder: string;
  selectedFill: string;
  selectedBorder: string;
  borderWidth: number;
  borderWidthSelected: number;
};

export type SigmaGraphEdgeAttributes = {
  size: number;
  label: string;
  relationId: string;
  entityId: string;
  color: string;
  hoverColor: string;
  selectedColor: string;
  curvature: number;
};

function isObjectNodeColor(
  color: MaterialsHypergraphVisNodeRecord['color'],
): color is MaterialsHypergraphVisNodeColor {
  return typeof color === 'object' && color !== null && 'background' in color && 'border' in color;
}

function isObjectEdgeColor(
  color: MaterialsHypergraphVisEdgeRecord['color'],
): color is MaterialsHypergraphVisEdgeColor {
  return typeof color === 'object' && color !== null && 'color' in color;
}

export function resolveSigmaNodePalette(
  node: MaterialsHypergraphVisNodeRecord,
  theme: MaterialsHypergraphVisTheme,
): ResolvedNodePalette {
  const borderWidth = node.borderWidth ?? (node.graphRole === 'relation' ? 1.1 : 1.6);
  const borderWidthSelected =
    node.borderWidthSelected ?? (node.graphRole === 'relation' ? 2.4 : 3.2);
  const labelColor = HYPERGRAPH_LABEL_COLOR[theme];

  if (isObjectNodeColor(node.color)) {
    const fill = node.color.background || '#3B82F6';
    const border = node.color.border || labelColor;
    const hover = typeof node.color.hover === 'object' ? node.color.hover : null;
    const highlight = typeof node.color.highlight === 'object' ? node.color.highlight : null;
    return {
      fill,
      border,
      hoverFill: hover?.background ?? mixHexColors(fill, '#FFFFFF', 0.2),
      hoverBorder: hover?.border ?? mixHexColors(border, labelColor, 0.35),
      selectedFill: highlight?.background ?? mixHexColors(fill, '#FFFFFF', 0.32),
      selectedBorder: highlight?.border ?? labelColor,
      borderWidth,
      borderWidthSelected,
    };
  }

  const fill = typeof node.color === 'string' && parseHexColor(node.color) ? node.color : '#3B82F6';
  const border = mixHexColors(fill, labelColor, theme === 'dark' ? 0.34 : 0.3);
  return {
    fill,
    border,
    hoverFill: mixHexColors(fill, '#FFFFFF', theme === 'dark' ? 0.18 : 0.22),
    hoverBorder: mixHexColors(border, labelColor, 0.35),
    selectedFill: mixHexColors(fill, '#FFFFFF', theme === 'dark' ? 0.3 : 0.34),
    selectedBorder: labelColor,
    borderWidth,
    borderWidthSelected,
  };
}

export function resolveSigmaEdgePalette(
  edge: MaterialsHypergraphVisEdgeRecord,
  theme: MaterialsHypergraphVisTheme,
): ResolvedEdgePalette {
  const labelColor = HYPERGRAPH_LABEL_COLOR[theme];
  if (isObjectEdgeColor(edge.color)) {
    return {
      color: edge.color.color,
      hoverColor: edge.color.hover,
      selectedColor: edge.color.highlight,
    };
  }
  const base = typeof edge.color === 'string' ? edge.color : '#64748B';
  return {
    color: base,
    hoverColor: mixHexColors(base, labelColor, theme === 'dark' ? 0.6 : 0.35),
    selectedColor: mixHexColors(base, labelColor, theme === 'dark' ? 0.9 : 0.6),
  };
}

export function computeNodeRadiusBand(nodes: readonly MaterialsHypergraphVisNodeRecord[]) {
  let minVal = Number.POSITIVE_INFINITY;
  let maxVal = Number.NEGATIVE_INFINITY;
  for (const node of nodes) {
    const val = Number.isFinite(node.value) ? node.value : node.size;
    if (val < minVal) minVal = val;
    if (val > maxVal) maxVal = val;
  }
  const hasSpread = Number.isFinite(minVal) && Number.isFinite(maxVal) && maxVal > minVal;
  const span = hasSpread ? maxVal - minVal : 1;

  return (node: MaterialsHypergraphVisNodeRecord) => {
    const minR = node.graphRole === 'relation' ? RELATION_RADIUS_MIN : ENTITY_RADIUS_MIN;
    const maxR = node.graphRole === 'relation' ? RELATION_RADIUS_MAX : ENTITY_RADIUS_MAX;
    if (!hasSpread) return (minR + maxR) * 0.5;
    const val = Number.isFinite(node.value) ? node.value : node.size;
    const t = Math.max(0, Math.min(1, (val - minVal) / span));
    return minR + t * (maxR - minR);
  };
}

export function truncateSigmaNodeLabel(label: string, graphRole: 'entity' | 'relation' = 'entity') {
  const cacheKey = `${graphRole === 'relation' ? 'r' : 'e'}\u0000${label}`;
  const cached = truncatedLabelCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const maxWidth =
    graphRole === 'relation' ? RELATION_MAX_LABEL_WIDTH_PX : ENTITY_MAX_LABEL_WIDTH_PX;
  const fontSize = graphRole === 'relation' ? 10 : 11.5;
  const fitted = fitGraphLabel(label, maxWidth, (text) => estimateGraphLabelWidth(text, fontSize));
  if (truncatedLabelCache.size >= TRUNCATE_CACHE_LIMIT) truncatedLabelCache.clear();
  truncatedLabelCache.set(cacheKey, fitted);
  return fitted;
}

export function truncateSigmaEdgeLabel(label: string | undefined) {
  if (!label) return '';
  const cacheKey = `x\u0000${label}`;
  const cached = truncatedLabelCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const fitted = fitGraphLabel(label, EDGE_MAX_LABEL_WIDTH_PX, (text) =>
    estimateGraphLabelWidth(text, 9.5),
  );
  if (truncatedLabelCache.size >= TRUNCATE_CACHE_LIMIT) truncatedLabelCache.clear();
  truncatedLabelCache.set(cacheKey, fitted);
  return fitted;
}

/**
 * Single edges use `0` perpendicular offset so `pathVisContinuous` renders
 * vis-network's exact `continuous` 45-degree chamfer curve; parallel multi-edges
 * between the same node pair receive symmetric lateral spread so they never overlap.
 *
 * Returns `null` when the graph contains no parallel multi-edges, avoiding
 * 10k+ single-element array and curvature map allocations on simple/bipartite graphs.
 */
export function computeEdgeCurvatures(
  edges: readonly MaterialsHypergraphVisEdgeRecord[],
): Map<string, number> | null {
  const pairCounts = new Map<string, number>();
  let hasParallelEdges = false;

  for (const edge of edges) {
    const pairKey =
      edge.from <= edge.to ? `${edge.from}\u0000${edge.to}` : `${edge.to}\u0000${edge.from}`;
    const nextCount = (pairCounts.get(pairKey) ?? 0) + 1;
    pairCounts.set(pairKey, nextCount);
    if (nextCount > 1) hasParallelEdges = true;
  }

  if (!hasParallelEdges) return null;

  const groups = new Map<string, MaterialsHypergraphVisEdgeRecord[]>();
  for (const edge of edges) {
    const pairKey =
      edge.from <= edge.to ? `${edge.from}\u0000${edge.to}` : `${edge.to}\u0000${edge.from}`;
    if ((pairCounts.get(pairKey) ?? 0) <= 1) continue;
    const bucket = groups.get(pairKey);
    if (bucket) bucket.push(edge);
    else groups.set(pairKey, [edge]);
  }

  const curvatures = new Map<string, number>();
  for (const bucket of groups.values()) {
    const total = bucket.length;
    for (let index = 0; index < total; index += 1) {
      const edge = bucket[index];
      if (!edge) continue;
      const forwardSign = edge.from <= edge.to ? 1 : -1;
      const offset = index - (total - 1) / 2;
      curvatures.set(edge.id, offset * 0.14 * forwardSign);
    }
  }
  return curvatures;
}

function getGridCoordinate(index: number, total: number, tierY: number, columnGap: number) {
  const columns = Math.max(1, Math.ceil(Math.sqrt(total)));
  const rowIndex = Math.floor(index / columns);
  const columnIndex = index % columns;
  const rowCount = Math.max(1, Math.ceil(total / columns));
  const itemsInRow = rowIndex === rowCount - 1 ? total - rowIndex * columns : columns;
  const centeredColumn = columnIndex - (itemsInRow - 1) / 2;

  return {
    x: centeredColumn * columnGap,
    // WebGL +Y points upward: negate row offset so tier 0 sits at the top.
    y: tierY - (rowIndex - (rowCount - 1) / 2) * 96,
  };
}

export function computeHierarchicalPositions(
  graph: MaterialsHypergraphVisGraph,
): Map<string, { x: number; y: number }> {
  const degreeById = new Map<string, number>();
  for (const edge of graph.edges) {
    degreeById.set(edge.from, (degreeById.get(edge.from) ?? 0) + 1);
    degreeById.set(edge.to, (degreeById.get(edge.to) ?? 0) + 1);
  }

  const relations = graph.nodes
    .filter((node) => node.graphRole === 'relation')
    .sort(
      (a, b) =>
        (degreeById.get(b.id) ?? 0) - (degreeById.get(a.id) ?? 0) || a.label.localeCompare(b.label),
    );
  const entities = graph.nodes
    .filter((node) => node.graphRole === 'entity')
    .sort(
      (a, b) =>
        Number(b.id === graph.rootEntityId) - Number(a.id === graph.rootEntityId) ||
        (degreeById.get(b.id) ?? 0) - (degreeById.get(a.id) ?? 0) ||
        a.label.localeCompare(b.label),
    );

  const topEntities = entities.filter((node) => node.id === graph.rootEntityId);
  const bottomEntities = entities.filter((node) => node.id !== graph.rootEntityId);
  const positions = new Map<string, { x: number; y: number }>();

  topEntities.forEach((node, index) => {
    positions.set(node.id, getGridCoordinate(index, topEntities.length, 250, 260));
  });
  relations.forEach((node, index) => {
    const tierY = topEntities.length > 0 ? 0 : 130;
    positions.set(node.id, getGridCoordinate(index, relations.length, tierY, 280));
  });
  bottomEntities.forEach((node, index) => {
    positions.set(node.id, getGridCoordinate(index, bottomEntities.length, -260, 220));
  });

  return positions;
}

export function buildSigmaNodeAttributes(
  node: MaterialsHypergraphVisNodeRecord,
  position: { x: number; y: number },
  radius: number,
  theme: MaterialsHypergraphVisTheme,
): SigmaGraphNodeAttributes {
  const palette = resolveSigmaNodePalette(node, theme);
  return {
    x: position.x,
    y: position.y,
    size: radius,
    label: truncateSigmaNodeLabel(node.label, node.graphRole),
    rawId: node.rawId,
    graphRole: node.graphRole,
    kind: node.kind,
    shape: resolveSigmaNodeShape(node),
    color: palette.fill,
    borderColor: palette.border,
    hoverFill: palette.hoverFill,
    hoverBorder: palette.hoverBorder,
    selectedFill: palette.selectedFill,
    selectedBorder: palette.selectedBorder,
    borderWidth: palette.borderWidth,
    borderWidthSelected: palette.borderWidthSelected,
  };
}
