export type HypergraphEntityKind =
  | 'material'
  | 'architecture'
  | 'method'
  | 'solvent'
  | 'antisolvent'
  | 'additive'
  | 'annealing'
  | 'other'
  | (string & {});

export type HypergraphRelationKind = 'stack' | 'layer' | 'cooccurrence' | 'other' | (string & {});

/**
 * @deprecated 旧的 WebGL 超图渲染器已移除，该类型仅为 `./materials-hypergraph-vis`
 * 子路径入口的兼容导出而保留，后续大版本会删除。新代码请勿使用。
 */
export type HypergraphRenderMode = 'bipartite' | 'projection';

export type HypergraphMetadataValue =
  | string
  | number
  | boolean
  | null
  | readonly string[]
  | readonly number[]
  | readonly boolean[]
  | readonly null[]
  | readonly unknown[]
  | Record<string, unknown>;

export type HypergraphMetadata = Record<string, HypergraphMetadataValue>;

export type HypergraphColor =
  | string
  | {
      border?: string;
      background?: string;
      highlight?: string | { border?: string; background?: string };
      hover?: string | { border?: string; background?: string };
    };

export type HypergraphEntity = {
  id: string;
  label: string;
  kind: HypergraphEntityKind;
  size?: number;
  color?: HypergraphColor;
  weight?: number;
  shape?: string;
  borderWidth?: number;
  borderWidthSelected?: number;
  shapeProperties?: {
    borderDashes?: boolean | number[];
  };
  metadata?: HypergraphMetadata;
};

export type HypergraphRelation = {
  id: string;
  label: string;
  kind?: HypergraphRelationKind;
  entityIds: readonly string[];
  weight?: number;
  color?: string;
  metadata?: HypergraphMetadata;
};

export type MaterialsHypergraphData = {
  entities: readonly HypergraphEntity[];
  relations: readonly HypergraphRelation[];
};

export type MaterialsHypergraphTheme = 'light' | 'dark';
