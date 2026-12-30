/**
 * Coexisting vis-network + vis-data Canvas 2D hypergraph entry.
 *
 * Strictly isolated from `sigma` and `graphology` at both runtime and type level.
 */
export {
  MaterialsHypergraphVisCanvas,
  MaterialsHypergraphVisViewer,
  buildMaterialsHypergraphVisGraph,
  buildMaterialsHypergraphVisGraphFromSanitizedData,
  getDefaultRootEntityId,
  getEntityById,
  getRelationById,
  getVisibleSelectionSummary,
  type MaterialsHypergraphVisCanvasAction,
  type MaterialsHypergraphVisCanvasHandle,
  type MaterialsHypergraphVisCanvasProps,
  type MaterialsHypergraphVisContextEntity,
  type MaterialsHypergraphVisData,
  type MaterialsHypergraphVisEdgeColor,
  type MaterialsHypergraphVisEdgeRecord,
  type MaterialsHypergraphVisGraph,
  type MaterialsHypergraphVisGraphRole,
  type MaterialsHypergraphVisLayout,
  type MaterialsHypergraphVisLayoutEngine,
  type MaterialsHypergraphVisNodeColor,
  type MaterialsHypergraphVisNodeRecord,
  type MaterialsHypergraphVisSelection,
  type MaterialsHypergraphVisTheme,
  type MaterialsHypergraphVisViewerProps,
} from './modules/materials/hypergraph-vis';

export {
  filterMaterialsHypergraphDataByEntityKinds,
  formatHypergraphMetadataValue,
  getFocusedMaterialsHypergraphData,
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
  HypergraphRenderMode,
  MaterialsHypergraphData,
  MaterialsHypergraphTheme,
} from './modules/materials/hypergraph/types';
