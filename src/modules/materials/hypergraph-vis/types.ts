import type { CSSProperties } from 'react';

import type {
  MaterialsHypergraphVisCanvasAction,
  MaterialsHypergraphVisContextEntity,
  MaterialsHypergraphVisData,
  MaterialsHypergraphVisGraph,
  MaterialsHypergraphVisLayout,
  MaterialsHypergraphVisLayoutEngine,
  MaterialsHypergraphVisTheme,
} from './graphTypes';

export type {
  MaterialsHypergraphNodeFont,
  MaterialsHypergraphNodeFontStyles,
  MaterialsHypergraphVisCanvasAction,
  MaterialsHypergraphVisContextEntity,
  MaterialsHypergraphVisData,
  MaterialsHypergraphVisEdgeColor,
  MaterialsHypergraphVisEdgeRecord,
  MaterialsHypergraphVisGraph,
  MaterialsHypergraphVisGraphRole,
  MaterialsHypergraphVisLayout,
  MaterialsHypergraphVisLayoutEngine,
  MaterialsHypergraphVisNodeColor,
  MaterialsHypergraphVisNodeRecord,
  MaterialsHypergraphVisSelection,
  MaterialsHypergraphVisTheme,
} from './graphTypes';

export type MaterialsHypergraphVisCanvasHandle = {
  zoomIn: () => void;
  zoomOut: () => void;
  fitView: () => void;
  clearSelection: () => void;
  focusEntity: (entityId: string) => void;
  focusRelation: (relationId: string) => void;
  capturePng: () => string | null;
  downloadPng: (fileName?: string) => string | null;
  enterFullscreen: () => Promise<void>;
  exitFullscreen: () => Promise<void>;
  toggleFullscreen: () => Promise<void>;
  startLayout: () => void;
  stopLayout: () => void;
  setLayout: (layout: MaterialsHypergraphVisLayout) => void;
};

export type MaterialsHypergraphVisCanvasProps = {
  graph: MaterialsHypergraphVisGraph;
  theme?: MaterialsHypergraphVisTheme;
  layout?: MaterialsHypergraphVisLayout;
  layoutEngine?: MaterialsHypergraphVisLayoutEngine;
  showEdgeArrows?: boolean;
  showHoverEmphasis?: boolean;
  className?: string;
  style?: CSSProperties;
  focusEntityId?: string | null;
  focusRelationId?: string | null;
  onSelectEntityId?: (entityId: string | null) => void;
  onSelectRelationId?: (relationId: string | null) => void;
  onActivateEntityId?: (entityId: string | null) => void;
  onActivateRelationId?: (relationId: string | null) => void;
  onContextEntity?: (contextEntity: MaterialsHypergraphVisContextEntity | null) => void;
  onCanvasAction?: (action: MaterialsHypergraphVisCanvasAction) => void;
  onLayoutChange?: (layout: MaterialsHypergraphVisLayout) => void;
};

export type MaterialsHypergraphVisViewerProps = {
  data: MaterialsHypergraphVisData;
  theme?: MaterialsHypergraphVisTheme;
  minHeightPx?: number;
  title?: string;
  subtitle?: string;
  className?: string;
  style?: CSSProperties;
  initialRootEntityId?: string | null;
  defaultDepth?: number;
  defaultLimit?: number | null;
  allowLoadFullGraph?: boolean;
  initialLayout?: MaterialsHypergraphVisLayout;
  layoutEngine?: MaterialsHypergraphVisLayoutEngine;
  showEdgeArrows?: boolean;
  showHoverEmphasis?: boolean;
  showSearch?: boolean;
  showSettings?: boolean;
  showSelectionSummary?: boolean;
  onSelectEntityId?: (entityId: string | null) => void;
  onSelectRelationId?: (relationId: string | null) => void;
  onExpandAsEgo?: (entityLabel: string) => void;
  onCanvasAction?: (action: MaterialsHypergraphVisCanvasAction) => void;
};
