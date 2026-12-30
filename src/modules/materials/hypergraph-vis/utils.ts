import type {
  HypergraphEntity,
  HypergraphRelation,
  MaterialsHypergraphData,
} from '../hypergraph/types';
import { ENTITY_COLOR } from '../hypergraph/constants';
import {
  formatHypergraphMetadataValue,
  hasEntitySelection,
  hasRelationSelection,
  sanitizeMaterialsHypergraphData,
} from '../hypergraph/utils';
import type {
  MaterialsHypergraphVisEdgeColor,
  MaterialsHypergraphVisEdgeRecord,
  MaterialsHypergraphVisGraph,
  MaterialsHypergraphVisNodeColor,
  MaterialsHypergraphVisNodeRecord,
  MaterialsHypergraphVisTheme,
} from './graphTypes';
import {
  HYPERGRAPH_CANVAS_BACKGROUND,
  HYPERGRAPH_LABEL_COLOR,
  mixHexColors,
  parseHexColor,
} from './colorContrast';

const RELATION_COLOR_LIGHT: Record<string, string> = {
  stack: '#5F7288',
  layer: '#3B82F6',
  cooccurrence: '#71859D',
  other: '#64748B',
};

const RELATION_COLOR_DARK: Record<string, string> = {
  stack: '#A9B8C8',
  layer: '#78A9FF',
  cooccurrence: '#93A9C7',
  other: '#9CB0C9',
};

const RELATION_NODE_COLOR_LIGHT: Record<string, string> = {
  stack: '#14B8A6',
  layer: '#FACC15',
  cooccurrence: '#06B6D4',
  other: '#84CC16',
};

const RELATION_NODE_COLOR_DARK: Record<string, string> = {
  stack: '#2DD4BF',
  layer: '#FDE047',
  cooccurrence: '#22D3EE',
  other: '#A3E635',
};

const EDGE_LABEL_VISIBILITY_LIMIT = 220;

/* -------------------------------------------------------------------------- */
/* Node and edge presentation                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Node styling is deliberately two-tiered, because a bipartite hypergraph
 * renders two very different things on one canvas: entities are its content,
 * relation nodes are connectors. Giving both the same border weight (the
 * previous `nodes.borderWidth: 1.2` for everything) made a large graph read as
 * an even field of identical dots.
 */
const ENTITY_BORDER_WIDTH = 1.6;
const ENTITY_BORDER_WIDTH_SELECTED = 3.2;
const RELATION_BORDER_WIDTH = 1;
const RELATION_BORDER_WIDTH_SELECTED = 2.4;

/**
 * Relation nodes keep their hue in the *ring* and lose it in the *fill*: the
 * raw palette (`#FDE047` for a layer relation) is a light colour, and vis-network
 * draws a `box` label inside the shape, which turned white-on-yellow into a
 * 1.2:1 label. The fill is mixed toward the canvas background instead, so the
 * theme label colour keeps its contrast, and the untinted ring keeps the
 * relation kind identifiable.
 */
const RELATION_FILL_TOWARD_BACKGROUND_DARK = 0.72;
const RELATION_FILL_TOWARD_BACKGROUND_LIGHT = 0.82;

/**
 * Ring mixes. Entities get a rim in the theme label colour (a light rim on the
 * dark theme, a dark rim on the light one) so the shape separates from the
 * background; relation rings are already saturated, but a light-theme yellow
 * ring needs to be deepened before it reaches 3:1 against `#f8fafc`.
 */
const ENTITY_RING_TOWARD_LABEL_DARK = 0.34;
const ENTITY_RING_TOWARD_LABEL_LIGHT = 0.3;
const RELATION_RING_TOWARD_LABEL_LIGHT = 0.42;

/**
 * Hover and selection have to be told apart at a glance. With a plain colour
 * string vis-network gives both states the same "lighter" colour, so the two
 * states are built explicitly instead: hover lifts the fill slightly and
 * mid-tones the ring, selection lifts it further and swaps the ring for the
 * theme label colour, on top of the thicker `borderWidthSelected` ring.
 */
const HOVER_FILL_LIFT_DARK = 0.16;
const HOVER_FILL_LIFT_LIGHT = 0.22;
const SELECTED_FILL_LIFT_DARK = 0.3;
const SELECTED_FILL_LIFT_LIGHT = 0.34;
const HOVER_RING_TOWARD_LABEL = 0.35;

function isDarkTheme(theme: MaterialsHypergraphVisTheme) {
  return theme === 'dark';
}

function getThemeBackground(theme: MaterialsHypergraphVisTheme) {
  return HYPERGRAPH_CANVAS_BACKGROUND[theme];
}

function getThemeLabelColor(theme: MaterialsHypergraphVisTheme) {
  return HYPERGRAPH_LABEL_COLOR[theme];
}

/**
 * Builds the four-state colour set for a node fill and its ring.
 *
 * A data-provided colour that is not a hex string (`rgb(...)`, a CSS name, a
 * gradient-ish token) cannot be mixed, so it is passed through unchanged and
 * vis-network falls back to its own derivation — the previous behaviour, never
 * an invalid `fillStyle`.
 */
function buildNodeColors(
  fill: string,
  ring: string,
  theme: MaterialsHypergraphVisTheme,
): MaterialsHypergraphVisNodeColor | string {
  if (!parseHexColor(fill) || !parseHexColor(ring)) return fill;

  const dark = isDarkTheme(theme);
  const labelColor = getThemeLabelColor(theme);

  return {
    background: fill,
    border: ring,
    hover: {
      background: mixHexColors(
        fill,
        '#FFFFFF',
        dark ? HOVER_FILL_LIFT_DARK : HOVER_FILL_LIFT_LIGHT,
      ),
      border: mixHexColors(ring, labelColor, HOVER_RING_TOWARD_LABEL),
    },
    highlight: {
      background: mixHexColors(
        fill,
        '#FFFFFF',
        dark ? SELECTED_FILL_LIFT_DARK : SELECTED_FILL_LIFT_LIGHT,
      ),
      border: labelColor,
    },
  };
}

function getEntityNodeColors(entity: HypergraphEntity, theme: MaterialsHypergraphVisTheme) {
  const dataColor = entity.color;
  // An explicit colour object from the data is presentation the host already
  // decided on (it can carry its own hover/highlight rings); leave it alone.
  if (dataColor && typeof dataColor === 'object') return dataColor;

  const fill = getEntityColor(entity);
  const ring = mixHexColors(
    fill,
    getThemeLabelColor(theme),
    isDarkTheme(theme) ? ENTITY_RING_TOWARD_LABEL_DARK : ENTITY_RING_TOWARD_LABEL_LIGHT,
  );
  return buildNodeColors(fill, ring, theme);
}

function getRelationNodeColors(relation: HypergraphRelation, theme: MaterialsHypergraphVisTheme) {
  const hue = getRelationNodeColor(relation, theme);
  const dark = isDarkTheme(theme);
  const fill = mixHexColors(
    hue,
    getThemeBackground(theme),
    dark ? RELATION_FILL_TOWARD_BACKGROUND_DARK : RELATION_FILL_TOWARD_BACKGROUND_LIGHT,
  );
  const ring = dark
    ? hue
    : mixHexColors(hue, getThemeLabelColor(theme), RELATION_RING_TOWARD_LABEL_LIGHT);
  return buildNodeColors(fill, ring, theme);
}

/**
 * Edge colour states. Same reasoning as the node states: a colour string makes
 * vis-network derive hover and highlight from one shared "lighter" transform.
 *
 * The two themes mix by different amounts on purpose. Every edge colour is
 * composited at `edges.color.opacity` (0.92 light / 0.55 dark), and that
 * composite is what sets how much headroom a brighter state has: in the light
 * theme a 0.35/0.6 mix toward `#0f172a` moves the drawn line from 3.2-4.0:1 to
 * 1.54-1.63:1 (hover) and 2.11-2.40:1 (selected) against the un-hovered line,
 * while the dark theme's shorter range needs 0.6/0.9 toward `#f8fafc` to reach
 * 1.38-1.49:1 and 1.59-1.79:1.
 */
const EDGE_HOVER_MIX_LIGHT = 0.35;
const EDGE_HIGHLIGHT_MIX_LIGHT = 0.6;
const EDGE_HOVER_MIX_DARK = 0.6;
const EDGE_HIGHLIGHT_MIX_DARK = 0.9;

function buildEdgeColors(
  color: string,
  theme: MaterialsHypergraphVisTheme,
): MaterialsHypergraphVisEdgeColor | string {
  if (!parseHexColor(color)) return color;

  const dark = isDarkTheme(theme);
  const labelColor = getThemeLabelColor(theme);
  return {
    color,
    hover: mixHexColors(color, labelColor, dark ? EDGE_HOVER_MIX_DARK : EDGE_HOVER_MIX_LIGHT),
    highlight: mixHexColors(
      color,
      labelColor,
      dark ? EDGE_HIGHLIGHT_MIX_DARK : EDGE_HIGHLIGHT_MIX_LIGHT,
    ),
  };
}

type RuntimeNode =
  | {
      id: string;
      graphRole: 'entity';
      entity: HypergraphEntity;
    }
  | {
      id: string;
      graphRole: 'relation';
      relation: HypergraphRelation;
    };

type RuntimeGraph = {
  adjacency: Map<string, Set<string>>;
  runtimeNodes: Map<string, RuntimeNode>;
};

const runtimeGraphCache = new WeakMap<MaterialsHypergraphData, RuntimeGraph>();

function getRelationColor(relation: HypergraphRelation, theme: MaterialsHypergraphVisTheme) {
  const palette = theme === 'dark' ? RELATION_COLOR_DARK : RELATION_COLOR_LIGHT;
  return relation.color ?? palette[relation.kind ?? 'other'] ?? palette.other;
}

function getRelationNodeColor(relation: HypergraphRelation, theme: MaterialsHypergraphVisTheme) {
  const palette = theme === 'dark' ? RELATION_NODE_COLOR_DARK : RELATION_NODE_COLOR_LIGHT;
  return palette[relation.kind ?? 'other'] ?? palette.other;
}

function getEntityColor(entity: HypergraphEntity): string {
  const color = entity.color;
  if (typeof color === 'string') return color;
  return ENTITY_COLOR[entity.kind] ?? ENTITY_COLOR.other;
}

function getRelationNodeId(relationId: string) {
  return `rel:${relationId}`;
}

function normalizeNodeSize(size: number | undefined, fallback: number) {
  if (!Number.isFinite(size)) return fallback;
  return Math.max(8, Math.min(36, Number(size)));
}

function getRelationNodeShape(relation: HypergraphRelation) {
  return relation.kind === 'layer' ? 'box' : 'square';
}

function buildRuntimeGraph(data: MaterialsHypergraphData): RuntimeGraph {
  const adjacency = new Map<string, Set<string>>();
  const runtimeNodes = new Map<string, RuntimeNode>();

  for (const entity of data.entities) {
    runtimeNodes.set(entity.id, { id: entity.id, graphRole: 'entity', entity });
    adjacency.set(entity.id, new Set<string>());
  }

  for (const relation of data.relations) {
    const relationNodeId = getRelationNodeId(relation.id);
    runtimeNodes.set(relationNodeId, { id: relationNodeId, graphRole: 'relation', relation });
    adjacency.set(relationNodeId, new Set<string>());

    for (const entityId of relation.entityIds) {
      if (!runtimeNodes.has(entityId)) continue;
      adjacency.get(relationNodeId)?.add(entityId);
      adjacency.get(entityId)?.add(relationNodeId);
    }
  }

  return { adjacency, runtimeNodes };
}

function getRuntimeGraph(data: MaterialsHypergraphData) {
  const cachedRuntimeGraph = runtimeGraphCache.get(data);
  if (cachedRuntimeGraph) return cachedRuntimeGraph;

  const runtimeGraph = buildRuntimeGraph(data);
  runtimeGraphCache.set(data, runtimeGraph);
  return runtimeGraph;
}

export function getDefaultRootEntityId(
  data: MaterialsHypergraphData,
  preferredEntityId?: string | null,
) {
  if (preferredEntityId && data.entities.some((entity) => entity.id === preferredEntityId)) {
    return preferredEntityId;
  }

  return data.entities[0]?.id ?? null;
}

export function buildMaterialsHypergraphVisGraph(
  rawData: MaterialsHypergraphData,
  {
    rootEntityId,
    depth,
    limit,
    showFullGraph,
    theme,
  }: {
    rootEntityId?: string | null;
    depth: number;
    limit: number | null;
    showFullGraph: boolean;
    theme: MaterialsHypergraphVisTheme;
  },
): MaterialsHypergraphVisGraph {
  return buildMaterialsHypergraphVisGraphFromSanitizedData(
    sanitizeMaterialsHypergraphData(rawData),
    {
      rootEntityId,
      depth,
      limit,
      showFullGraph,
      theme,
    },
  );
}

export function buildMaterialsHypergraphVisGraphFromSanitizedData(
  data: MaterialsHypergraphData,
  {
    rootEntityId,
    depth,
    limit,
    showFullGraph,
    theme,
  }: {
    rootEntityId?: string | null;
    depth: number;
    limit: number | null;
    showFullGraph: boolean;
    theme: MaterialsHypergraphVisTheme;
  },
): MaterialsHypergraphVisGraph {
  const { adjacency, runtimeNodes } = getRuntimeGraph(data);
  const resolvedRootEntityId = getDefaultRootEntityId(data, rootEntityId);

  const visibleNodeIds = new Set<string>();
  let truncated = false;

  if (showFullGraph || !resolvedRootEntityId) {
    for (const nodeId of runtimeNodes.keys()) {
      visibleNodeIds.add(nodeId);
    }
  } else {
    const queue: Array<{ nodeId: string; nextDepth: number }> = [
      { nodeId: resolvedRootEntityId, nextDepth: 0 },
    ];
    let queueIndex = 0;
    const maxNodes = limit && limit > 0 ? limit : null;

    while (queueIndex < queue.length) {
      const current = queue[queueIndex];
      queueIndex += 1;
      if (!current) break;
      if (visibleNodeIds.has(current.nodeId)) continue;

      if (maxNodes !== null && visibleNodeIds.size >= maxNodes) {
        truncated = true;
        break;
      }

      visibleNodeIds.add(current.nodeId);

      if (current.nextDepth >= depth) {
        continue;
      }

      const neighbors = adjacency.get(current.nodeId);
      if (!neighbors) continue;

      for (const neighborId of neighbors) {
        if (!visibleNodeIds.has(neighborId)) {
          queue.push({ nodeId: neighborId, nextDepth: current.nextDepth + 1 });
        }
      }
    }

    if (!truncated) {
      for (const nodeId of visibleNodeIds) {
        const neighbors = adjacency.get(nodeId);
        if (!neighbors) continue;
        for (const neighborId of neighbors) {
          if (!visibleNodeIds.has(neighborId)) {
            truncated = true;
            break;
          }
        }
        if (truncated) break;
      }
    }
  }

  const visibleEntityIds = new Set<string>();
  const visibleRelationIds = new Set<string>();
  const nodes: MaterialsHypergraphVisNodeRecord[] = [];

  for (const nodeId of visibleNodeIds) {
    const runtimeNode = runtimeNodes.get(nodeId);
    if (!runtimeNode) continue;

    if (runtimeNode.graphRole === 'entity') {
      const entityNode: MaterialsHypergraphVisNodeRecord = {
        id: runtimeNode.entity.id,
        label: runtimeNode.entity.label,
        title: `${runtimeNode.entity.id}\n${runtimeNode.entity.label}`,
        graphRole: 'entity',
        rawId: runtimeNode.entity.id,
        kind: runtimeNode.entity.kind,
        color: getEntityNodeColors(runtimeNode.entity, theme),
        shape: runtimeNode.entity.shape,
        borderWidth: runtimeNode.entity.borderWidth ?? ENTITY_BORDER_WIDTH,
        borderWidthSelected: runtimeNode.entity.borderWidthSelected ?? ENTITY_BORDER_WIDTH_SELECTED,
        ...(runtimeNode.entity.shapeProperties
          ? { shapeProperties: runtimeNode.entity.shapeProperties }
          : {}),
        size: normalizeNodeSize(runtimeNode.entity.size, 22),
        value: normalizeNodeSize(runtimeNode.entity.weight, 22),
      };

      visibleEntityIds.add(runtimeNode.entity.id);
      nodes.push(entityNode);
      continue;
    }

    visibleRelationIds.add(runtimeNode.relation.id);
    nodes.push({
      id: runtimeNode.id,
      label: runtimeNode.relation.label,
      title: `${runtimeNode.relation.id}\n${runtimeNode.relation.label}`,
      graphRole: 'relation',
      rawId: runtimeNode.relation.id,
      kind: runtimeNode.relation.kind ?? 'other',
      color: getRelationNodeColors(runtimeNode.relation, theme),
      shape: getRelationNodeShape(runtimeNode.relation),
      borderWidth: RELATION_BORDER_WIDTH,
      borderWidthSelected: RELATION_BORDER_WIDTH_SELECTED,
      size: normalizeNodeSize(runtimeNode.relation.weight, 18),
      value: normalizeNodeSize(runtimeNode.relation.weight, 18),
    });
  }

  let visibleEdgeCount = 0;

  for (const relation of data.relations) {
    const relationNodeId = getRelationNodeId(relation.id);
    if (!visibleNodeIds.has(relationNodeId)) continue;

    for (const entityId of relation.entityIds) {
      if (visibleEntityIds.has(entityId)) {
        visibleEdgeCount += 1;
      }
    }
  }

  const shouldShowEdgeLabels = visibleEdgeCount <= EDGE_LABEL_VISIBILITY_LIMIT;
  const edges: MaterialsHypergraphVisEdgeRecord[] = [];

  for (const relation of data.relations) {
    const relationNodeId = getRelationNodeId(relation.id);
    if (!visibleNodeIds.has(relationNodeId)) continue;

    for (const entityId of relation.entityIds) {
      if (!visibleEntityIds.has(entityId)) continue;

      edges.push({
        id: `${relation.id}::${entityId}`,
        from: relationNodeId,
        to: entityId,
        relationId: relation.id,
        entityId,
        label: shouldShowEdgeLabels ? relation.label : undefined,
        color: buildEdgeColors(getRelationColor(relation, theme), theme),
        width: Math.max(1.8, Math.min(3.8, 1.45 + Math.log2((relation.weight ?? 1) + 1))),
        title: `${relation.label} -> ${entityId}`,
        arrows: {
          to: {
            enabled: true,
          },
        },
      });
    }
  }

  return {
    nodes,
    edges,
    sourceData: data,
    visibleEntityIds,
    visibleRelationIds,
    rootEntityId: resolvedRootEntityId,
    truncated,
    edgeLabelsHidden: !shouldShowEdgeLabels,
    requestedDepth: depth,
    requestedLimit: limit,
  };
}

export function getEntityById(data: MaterialsHypergraphData, entityId: string | null) {
  if (!entityId) return null;
  const runtimeNode = getRuntimeGraph(data).runtimeNodes.get(entityId);
  return runtimeNode?.graphRole === 'entity' ? runtimeNode.entity : null;
}

export function getRelationById(data: MaterialsHypergraphData, relationId: string | null) {
  if (!relationId) return null;
  const runtimeNode = getRuntimeGraph(data).runtimeNodes.get(getRelationNodeId(relationId));
  return runtimeNode?.graphRole === 'relation' ? runtimeNode.relation : null;
}

export function getVisibleSelectionSummary(
  data: MaterialsHypergraphData,
  entityId: string | null,
  relationId: string | null,
) {
  if (entityId) {
    const entity = getEntityById(data, entityId);
    return entity ? { type: 'entity' as const, entity } : null;
  }

  if (relationId) {
    const relation = getRelationById(data, relationId);
    return relation ? { type: 'relation' as const, relation } : null;
  }

  return null;
}

export function hasVisibleEntitySelection(
  graph: MaterialsHypergraphVisGraph,
  entityId: string | null,
) {
  if (!entityId || !graph.visibleEntityIds.has(entityId)) return false;
  return hasEntitySelection(graph.sourceData, entityId);
}

export function hasVisibleRelationSelection(
  graph: MaterialsHypergraphVisGraph,
  relationId: string | null,
) {
  if (!relationId || !graph.visibleRelationIds.has(relationId)) return false;
  return hasRelationSelection(graph.sourceData, relationId);
}

export function buildMetadataRows(metadata?: Record<string, unknown>) {
  return Object.entries(metadata ?? {}).map(([key, value]) => ({
    key,
    value: formatHypergraphMetadataValue(value),
  }));
}
