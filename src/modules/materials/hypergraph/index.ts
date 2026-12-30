export {
  formatHypergraphMetadataValue,
  getFocusedMaterialsHypergraphData,
  sanitizeMaterialsHypergraphData,
} from './utils';

export type {
  HypergraphEntity,
  HypergraphEntityKind,
  HypergraphMetadata,
  HypergraphMetadataValue,
  HypergraphRelation,
  HypergraphRelationKind,
  MaterialsHypergraphData,
  MaterialsHypergraphTheme,
} from './types';

/**
 * hypergraph-vis 是当前唯一的超图实现，这里一并转出它的公开类型，
 * 方便既有的 `@/modules/materials/hypergraph` 深层引入继续拿到 vis 侧类型。
 * 组件与运行时函数请直接从 `./hypergraph-vis`（或包入口 `./materials`）引入。
 */
export type {
  MaterialsHypergraphVisCanvasAction,
  MaterialsHypergraphVisCanvasHandle,
  MaterialsHypergraphVisCanvasProps,
  MaterialsHypergraphVisContextEntity,
  MaterialsHypergraphVisData,
  MaterialsHypergraphVisEdgeRecord,
  MaterialsHypergraphVisGraph,
  MaterialsHypergraphVisLayout,
  MaterialsHypergraphVisNodeRecord,
  MaterialsHypergraphVisSelection,
  MaterialsHypergraphVisTheme,
  MaterialsHypergraphVisViewerProps,
} from '../hypergraph-vis';
