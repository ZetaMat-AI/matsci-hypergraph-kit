/**
 * Zero-React, zero-renderer core data model, sanitization, BFS window builder,
 * deterministic seeding, WCAG 2.1 contrast arithmetic, and codepoint-safe label truncation.
 */
export {
  ALL_ENTITY_KINDS,
  ENTITY_COLOR,
  KIND_LABEL,
} from './modules/materials/hypergraph/constants';
export {
  filterMaterialsHypergraphDataByEntityKinds,
  formatHypergraphMetadataValue,
  getFocusedMaterialsHypergraphData,
  hasEntitySelection,
  hasRelationSelection,
  sanitizeMaterialsHypergraphData,
} from './modules/materials/hypergraph/utils';
export type {
  HypergraphColor,
  HypergraphEntity,
  HypergraphEntityKind,
  HypergraphMetadata,
  HypergraphMetadataValue,
  HypergraphRelation,
  HypergraphRelationKind,
  MaterialsHypergraphData,
  MaterialsHypergraphTheme,
} from './modules/materials/hypergraph/types';

export {
  HYPERGRAPH_CANVAS_BACKGROUND,
  HYPERGRAPH_LABEL_COLOR,
  WCAG_TEXT_CONTRAST_MIN,
  clampUnitInterval,
  compositeHexColors,
  contrastRatio,
  mixHexColors,
  parseHexColor,
  pickReadableHexColor,
  relativeLuminance,
  toHexColor,
  type RgbColor,
} from './modules/materials/hypergraph-vis/colorContrast';

export {
  EDGE_LABEL_FONT_SIZE_PX,
  EDGE_LABEL_MAX_WIDTH_PX,
  LABEL_ELLIPSIS,
  NODE_LABEL_FONT_SIZE_PX,
  NODE_LABEL_MAX_WIDTH_PX,
  estimateGraphLabelWidth,
  fitGraphLabel,
  type GraphLabelMeasurer,
} from './modules/materials/hypergraph-vis/labelFit';

export {
  hashGraphSeed,
  initialGraphPosition,
  positionNewGraphNode,
  type GraphPosition,
} from './modules/materials/hypergraph-vis/graphSeeding';

export {
  computeHoverDepths,
  emphasisTierEdgeOpacity,
  emphasisTierForDepth,
  emphasisTierOpacity,
  type EmphasisTier,
} from './modules/materials/hypergraph-vis/hoverEmphasis';

export {
  buildMaterialsHypergraphVisGraph,
  buildMaterialsHypergraphVisGraph as buildMaterialsHypergraphGraph,
  buildMaterialsHypergraphVisGraphFromSanitizedData,
  buildMaterialsHypergraphVisGraphFromSanitizedData as buildMaterialsHypergraphGraphFromSanitizedData,
  buildMetadataRows,
  getDefaultRootEntityId,
  getEntityById,
  getRelationById,
  getVisibleSelectionSummary,
} from './modules/materials/hypergraph-vis/utils';

export type {
  MaterialsHypergraphNodeFont,
  MaterialsHypergraphNodeFontStyles,
  MaterialsHypergraphVisData,
  MaterialsHypergraphVisEdgeColor,
  MaterialsHypergraphVisEdgeRecord,
  MaterialsHypergraphVisGraph,
  MaterialsHypergraphVisGraphRole,
  MaterialsHypergraphVisLayout,
  MaterialsHypergraphVisNodeColor,
  MaterialsHypergraphVisNodeRecord,
  MaterialsHypergraphVisSelection,
  MaterialsHypergraphVisTheme,
} from './modules/materials/hypergraph-vis/graphTypes';
