/**
 * Recommended WebGL2 hypergraph entry powered by Sigma.js v4 + Graphology +
 * Barnes-Hut ForceAtlas2 Web Worker physics.
 *
 * Strictly isolated from `vis-network` and `vis-data` at both runtime and type level.
 */
export {
  MaterialsHypergraphSigmaCanvas,
  MaterialsHypergraphSigmaCanvas as MaterialsHypergraphCanvas,
  MaterialsHypergraphSigmaViewer,
  MaterialsHypergraphSigmaViewer as MaterialsHypergraphViewer,
  createHypergraphSigmaPrimitives,
  createSigmaPhysicsEngine,
  createSigmaPhysicsTransport,
  layerRingBorder,
  pathVisContinuous,
  resolveSigmaNodeShape,
  sdfHexagon,
  sdfStar,
  SIGMA_PHYSICS_DEFAULTS,
  type MaterialsHypergraphSigmaCanvasAction,
  type MaterialsHypergraphSigmaCanvasAction as MaterialsHypergraphCanvasAction,
  type MaterialsHypergraphSigmaCanvasHandle,
  type MaterialsHypergraphSigmaCanvasHandle as MaterialsHypergraphCanvasHandle,
  type MaterialsHypergraphSigmaCanvasProps,
  type MaterialsHypergraphSigmaCanvasProps as MaterialsHypergraphCanvasProps,
  type MaterialsHypergraphSigmaContextEntity,
  type MaterialsHypergraphSigmaData,
  type MaterialsHypergraphSigmaGraph,
  type MaterialsHypergraphSigmaGraph as MaterialsHypergraphGraph,
  type MaterialsHypergraphSigmaLayout,
  type MaterialsHypergraphSigmaSelection,
  type MaterialsHypergraphSigmaTheme,
  type MaterialsHypergraphSigmaViewerProps,
  type MaterialsHypergraphSigmaViewerProps as MaterialsHypergraphViewerProps,
  type SigmaShapeName,
} from './modules/materials/hypergraph-sigma';

export {
  buildMaterialsHypergraphVisGraph,
  buildMaterialsHypergraphVisGraph as buildMaterialsHypergraphSigmaGraph,
  buildMaterialsHypergraphVisGraph as buildMaterialsHypergraphGraph,
  buildMaterialsHypergraphVisGraphFromSanitizedData,
  buildMaterialsHypergraphVisGraphFromSanitizedData as buildMaterialsHypergraphSigmaGraphFromSanitizedData,
  buildMaterialsHypergraphVisGraphFromSanitizedData as buildMaterialsHypergraphGraphFromSanitizedData,
  getDefaultRootEntityId,
  getEntityById,
  getRelationById,
  getVisibleSelectionSummary,
} from './modules/materials/hypergraph-vis/utils';

export type {
  MaterialsHypergraphNodeFont,
  MaterialsHypergraphNodeFontStyles,
  MaterialsHypergraphVisCanvasAction,
  MaterialsHypergraphVisCanvasHandle,
  MaterialsHypergraphVisCanvasProps,
  MaterialsHypergraphVisContextEntity,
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
  MaterialsHypergraphVisViewerProps,
} from './modules/materials/hypergraph-vis/types';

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
  MaterialsHypergraphData,
  MaterialsHypergraphTheme,
} from './modules/materials/hypergraph/types';
