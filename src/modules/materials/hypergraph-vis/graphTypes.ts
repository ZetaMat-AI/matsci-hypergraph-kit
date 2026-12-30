import type {
  HypergraphEntity,
  HypergraphRelation,
  MaterialsHypergraphData,
  MaterialsHypergraphTheme,
} from '../hypergraph/types';

export type MaterialsHypergraphVisData = MaterialsHypergraphData;
export type MaterialsHypergraphVisTheme = MaterialsHypergraphTheme;

export type MaterialsHypergraphVisGraphRole = 'entity' | 'relation';
export type MaterialsHypergraphVisLayout = 'forceAtlas2' | 'hierarchical';
export type MaterialsHypergraphVisLayoutEngine = 'native' | 'worker';

export type MaterialsHypergraphVisNodeColor = {
  background: string;
  border: string;
  hover: {
    background: string;
    border: string;
  };
  highlight: {
    background: string;
    border: string;
  };
};

export type MaterialsHypergraphVisEdgeColor = {
  color: string;
  hover: string;
  highlight: string;
};

export type MaterialsHypergraphNodeFontStyles = {
  color?: string;
  size?: number;
  face?: string;
  mod?: string;
  vadjust?: number;
};

export type MaterialsHypergraphNodeFont = {
  color?: string;
  size?: number;
  face?: string;
  background?: string;
  strokeWidth?: number;
  strokeColor?: string;
  align?: string;
  vadjust?: number;
  multi?: boolean | string;
  bold?: string | MaterialsHypergraphNodeFontStyles;
  ital?: string | MaterialsHypergraphNodeFontStyles;
  boldital?: string | MaterialsHypergraphNodeFontStyles;
  mono?: string | MaterialsHypergraphNodeFontStyles;
};

export type MaterialsHypergraphVisNodeRecord = {
  id: string;
  label: string;
  title?: string;
  graphRole: MaterialsHypergraphVisGraphRole;
  rawId: string;
  kind: string;
  size: number;
  value: number;
  x?: number;
  y?: number;
  shape?: string;
  color?:
    | string
    | MaterialsHypergraphVisNodeColor
    | {
        border?: string;
        background?: string;
        highlight?: string | { border?: string; background?: string };
        hover?: string | { border?: string; background?: string };
      };
  borderWidth?: number;
  borderWidthSelected?: number;
  opacity?: number;
  fixed?: boolean | { x?: boolean; y?: boolean };
  physics?: boolean;
  hidden?: boolean;
  level?: number;
  mass?: number;
  group?: string;
  labelHighlightBold?: boolean;
  font?: string | MaterialsHypergraphNodeFont;
  margin?: {
    top?: number;
    right?: number;
    bottom?: number;
    left?: number;
  };
  shapeProperties?: {
    borderDashes?: boolean | number[];
    borderRadius?: number;
    interpolation?: boolean;
    useImageSize?: boolean;
    useBorderWithImage?: boolean;
    coordinateOrigin?: string;
  };
  widthConstraint?: number | boolean | { minimum?: number; maximum?: number };
};

export type MaterialsHypergraphVisEdgeRecord = {
  id: string;
  from: string;
  to: string;
  relationId: string;
  entityId: string;
  label?: string;
  color: string | MaterialsHypergraphVisEdgeColor;
  width: number;
  title?: string;
  arrows?: {
    to?: {
      enabled?: boolean;
    };
  };
};

export type MaterialsHypergraphVisGraph = {
  nodes: MaterialsHypergraphVisNodeRecord[];
  edges: MaterialsHypergraphVisEdgeRecord[];
  sourceData: MaterialsHypergraphData;
  visibleEntityIds: Set<string>;
  visibleRelationIds: Set<string>;
  rootEntityId: string | null;
  truncated: boolean;
  edgeLabelsHidden: boolean;
  requestedDepth: number;
  requestedLimit: number | null;
};

export type MaterialsHypergraphVisContextEntity =
  | {
      target: 'entity';
      entityId: string;
      x: number;
      y: number;
    }
  | {
      target: 'relation';
      relationId: string;
      x: number;
      y: number;
    }
  | {
      target: 'membership';
      relationId: string;
      entityId: string;
      x: number;
      y: number;
    }
  | {
      target: 'canvas';
      x: number;
      y: number;
    };

export type MaterialsHypergraphVisCanvasAction =
  | {
      type: 'create-entity';
      x: number;
      y: number;
    }
  | {
      type: 'create-relation';
      x: number;
      y: number;
    }
  | {
      type: 'delete-entity';
      entityId: string;
    }
  | {
      type: 'delete-relation';
      relationId: string;
      entityId?: string;
    }
  | {
      type: 'expand-entity';
      entityId: string;
    }
  | {
      type: 'clear-canvas';
    }
  | {
      type: 'load-full-graph';
    }
  | {
      type: 'screenshot';
      dataUrl: string | null;
    }
  | {
      type: 'layout-change';
      layout: MaterialsHypergraphVisLayout;
    };

export type MaterialsHypergraphVisSelection =
  | { type: 'entity'; entity: HypergraphEntity }
  | { type: 'relation'; relation: HypergraphRelation }
  | null;
