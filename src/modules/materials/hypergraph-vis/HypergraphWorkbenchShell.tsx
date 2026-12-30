import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ForwardRefExoticComponent,
  type RefAttributes,
} from 'react';

import type { HypergraphEntity } from '../hypergraph/types';
import {
  formatHypergraphMetadataValue,
  sanitizeMaterialsHypergraphData,
} from '../hypergraph/utils';
import type {
  MaterialsHypergraphVisCanvasHandle,
  MaterialsHypergraphVisCanvasProps,
  MaterialsHypergraphVisContextEntity,
  MaterialsHypergraphVisLayout,
  MaterialsHypergraphVisSelection,
  MaterialsHypergraphVisViewerProps,
} from './types';
import {
  buildMaterialsHypergraphVisGraphFromSanitizedData,
  buildMetadataRows,
  getDefaultRootEntityId,
  getEntityById,
  getVisibleSelectionSummary,
  hasVisibleEntitySelection,
  hasVisibleRelationSelection,
} from './utils';

const DEFAULT_DEPTH = 2;
const DEFAULT_LIMIT = 250;
const MIN_DEPTH = 1;
const MAX_DEPTH = 6;

export type HypergraphCanvasComponent = ForwardRefExoticComponent<
  MaterialsHypergraphVisCanvasProps & RefAttributes<MaterialsHypergraphVisCanvasHandle>
>;

export type HypergraphWorkbenchShellProps = MaterialsHypergraphVisViewerProps & {
  CanvasComponent: HypergraphCanvasComponent;
};

function normalizeDepth(depth: number | null | undefined) {
  const resolved = Number.isFinite(depth) ? Number(depth) : DEFAULT_DEPTH;
  return Math.max(MIN_DEPTH, Math.min(MAX_DEPTH, resolved || DEFAULT_DEPTH));
}

function normalizeLimit(limit: number | null | undefined) {
  if (limit === null || limit === undefined) return null;
  return Math.max(1, Number(limit) || 1);
}

function getSelectionMeta(selection: MaterialsHypergraphVisSelection) {
  if (!selection) return '';

  if (selection.type === 'entity') {
    return selection.entity.kind;
  }

  return `${selection.relation.entityIds.length} members`;
}

export function HypergraphWorkbenchShell({
  CanvasComponent,
  data,
  theme = 'light',
  minHeightPx = 640,
  title = 'Materials Hypergraph',
  subtitle = 'Local window first, stabilize once, then freeze',
  className,
  style,
  initialRootEntityId = null,
  defaultDepth = DEFAULT_DEPTH,
  defaultLimit = DEFAULT_LIMIT,
  allowLoadFullGraph = true,
  initialLayout = 'forceAtlas2',
  layoutEngine,
  showEdgeArrows = true,
  showHoverEmphasis = true,
  showSearch = true,
  showSettings = true,
  showSelectionSummary = true,
  onSelectEntityId,
  onSelectRelationId,
  onExpandAsEgo,
  onCanvasAction,
}: HypergraphWorkbenchShellProps) {
  const sanitizedData = useMemo(() => sanitizeMaterialsHypergraphData(data), [data]);
  const canvasRef = useRef<MaterialsHypergraphVisCanvasHandle | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);

  const [rootOverride, setRootOverride] = useState<string | null | undefined>(undefined);
  const [depthOverride, setDepthOverride] = useState<number | undefined>(undefined);
  const [limitOverride, setLimitOverride] = useState<number | null | undefined>(undefined);
  const [layoutOverride, setLayoutOverride] = useState<MaterialsHypergraphVisLayout | undefined>(
    undefined,
  );
  const [showFullGraph, setShowFullGraph] = useState(false);
  const [showLoadFullGraphDialog, setShowLoadFullGraphDialog] = useState(false);
  const [rawSelectedEntityId, setRawSelectedEntityId] = useState<string | null>(null);
  const [rawSelectedRelationId, setRawSelectedRelationId] = useState<string | null>(null);
  const [contextEntity, setContextEntity] = useState<MaterialsHypergraphVisContextEntity | null>(
    null,
  );
  const [rawSearchTargetId, setRawSearchTargetId] = useState('');

  const defaultRootId = useMemo(
    () => getDefaultRootEntityId(sanitizedData, initialRootEntityId),
    [initialRootEntityId, sanitizedData],
  );
  const rootEntityId =
    rootOverride !== undefined &&
    (rootOverride === null || sanitizedData.entities.some((entity) => entity.id === rootOverride))
      ? rootOverride
      : defaultRootId;
  const depth = depthOverride ?? normalizeDepth(defaultDepth);
  const limit = limitOverride !== undefined ? limitOverride : normalizeLimit(defaultLimit);
  const layout = layoutOverride ?? initialLayout;

  const clearSelectionState = () => {
    setRawSelectedEntityId(null);
    setRawSelectedRelationId(null);
    onSelectEntityId?.(null);
    onSelectRelationId?.(null);
  };

  const selectEntity = (entityId: string | null) => {
    setRawSelectedEntityId(entityId);
    setRawSelectedRelationId(null);
    onSelectEntityId?.(entityId);
    onSelectRelationId?.(null);
  };

  const selectRelation = (relationId: string | null) => {
    setRawSelectedRelationId(relationId);
    setRawSelectedEntityId(null);
    onSelectRelationId?.(relationId);
    onSelectEntityId?.(null);
  };

  const visGraph = useMemo(
    () =>
      buildMaterialsHypergraphVisGraphFromSanitizedData(sanitizedData, {
        rootEntityId,
        depth,
        limit,
        showFullGraph,
        theme,
      }),
    [depth, limit, rootEntityId, sanitizedData, showFullGraph, theme],
  );

  const selectedEntityId =
    rawSelectedEntityId && hasVisibleEntitySelection(visGraph, rawSelectedEntityId)
      ? rawSelectedEntityId
      : null;
  const selectedRelationId =
    rawSelectedRelationId && hasVisibleRelationSelection(visGraph, rawSelectedRelationId)
      ? rawSelectedRelationId
      : null;
  const searchTargetId =
    rawSearchTargetId.length > 0 &&
    (rawSearchTargetId.startsWith('rel:')
      ? visGraph.visibleRelationIds.has(rawSearchTargetId.slice(4))
      : visGraph.visibleEntityIds.has(rawSearchTargetId))
      ? rawSearchTargetId
      : '';

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (!contextMenuRef.current) {
        setContextEntity(null);
        return;
      }

      if (contextMenuRef.current.contains(event.target as Node)) {
        return;
      }

      setContextEntity(null);
    };

    window.addEventListener('pointerdown', handlePointerDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
    };
  }, []);

  const selection = useMemo(
    () => getVisibleSelectionSummary(visGraph.sourceData, selectedEntityId, selectedRelationId),
    [selectedEntityId, selectedRelationId, visGraph.sourceData],
  );

  const selectedRelationNeighbors = useMemo(() => {
    if (selection?.type !== 'relation') return [];
    const members: HypergraphEntity[] = [];
    for (const entityId of selection.relation.entityIds) {
      const entity = getEntityById(visGraph.sourceData, entityId);
      if (entity) members.push(entity);
    }
    return members;
  }, [selection, visGraph.sourceData]);

  const rootEntityOptionElements = useMemo(
    () =>
      sanitizedData.entities.map((entity) => (
        <option key={entity.id} value={entity.id}>
          {entity.label}
        </option>
      )),
    [sanitizedData.entities],
  );

  const searchOptionElements = useMemo(
    () =>
      visGraph.nodes.map((node) => (
        <option key={node.id} value={node.id}>
          {node.graphRole === 'entity' ? node.label : `${node.label} (relation)`}
        </option>
      )),
    [visGraph.nodes],
  );

  const applySearchTarget = () => {
    if (!searchTargetId) return;

    if (searchTargetId.startsWith('rel:')) {
      const relationId = searchTargetId.slice(4);
      selectRelation(relationId);
      canvasRef.current?.focusRelation(relationId);
      return;
    }

    selectEntity(searchTargetId);
    canvasRef.current?.focusEntity(searchTargetId);
  };

  const resetWindow = () => {
    setShowFullGraph(false);
    setDepthOverride(undefined);
    setLimitOverride(undefined);
    setRootOverride(undefined);
    clearSelectionState();
    setContextEntity(null);
    setRawSearchTargetId('');
    canvasRef.current?.clearSelection();
  };

  const closeContextMenu = () => {
    setContextEntity(null);
  };

  const handleContextAction = (action: 'focus' | 'center' | 'clear' | 'fit' | 'loadFull') => {
    if (!contextEntity) return;

    if (action === 'clear') {
      canvasRef.current?.clearSelection();
      onCanvasAction?.({ type: 'clear-canvas' });
      closeContextMenu();
      return;
    }

    if (action === 'fit') {
      canvasRef.current?.fitView();
      closeContextMenu();
      return;
    }

    if (action === 'loadFull') {
      setShowLoadFullGraphDialog(true);
      closeContextMenu();
      return;
    }

    if (contextEntity.target === 'entity') {
      if (action === 'focus') {
        canvasRef.current?.focusEntity(contextEntity.entityId);
      }
      if (action === 'center') {
        setShowFullGraph(false);
        setRootOverride(contextEntity.entityId);
        onCanvasAction?.({ type: 'expand-entity', entityId: contextEntity.entityId });
      }
      closeContextMenu();
      return;
    }

    if (contextEntity.target === 'relation') {
      canvasRef.current?.focusRelation(contextEntity.relationId);
      closeContextMenu();
      return;
    }

    if (contextEntity.target === 'membership') {
      canvasRef.current?.focusRelation(contextEntity.relationId);
      closeContextMenu();
    }
  };

  const confirmLoadFullGraph = () => {
    setShowFullGraph(true);
    setShowLoadFullGraphDialog(false);
    setContextEntity(null);
    onCanvasAction?.({ type: 'load-full-graph' });
  };

  const clearSelection = () => {
    clearSelectionState();
    canvasRef.current?.clearSelection();
  };

  const metadataRows = selection
    ? selection.type === 'entity'
      ? buildMetadataRows(selection.entity.metadata)
      : buildMetadataRows(selection.relation.metadata)
    : [];
  const resolvedHeight =
    typeof style?.height === 'number' || typeof style?.height === 'string'
      ? style.height
      : `${minHeightPx}px`;

  return (
    <div
      className={['mhk-root', className].filter(Boolean).join(' ')}
      data-theme={theme}
      style={{ minHeight: `${minHeightPx}px`, height: resolvedHeight, ...style }}
    >
      <div className="mhk-shell">
        <aside className="mhk-sidebar">
          <header className="mhk-header">
            <h1 className="mhk-title">{title}</h1>
            <p className="mhk-subtitle">{subtitle}</p>
          </header>

          {showSettings ? (
            <div className="mhk-section">
              <h2 className="mhk-section-title">Window</h2>
              <label className="mhk-field">
                <span className="mhk-field-label">Root entity</span>
                <select
                  className="mhk-select"
                  aria-label="Root entity"
                  value={rootEntityId ?? ''}
                  onChange={(event) => {
                    setShowFullGraph(false);
                    setRootOverride(event.target.value || null);
                  }}
                >
                  {rootEntityOptionElements}
                </select>
              </label>
              <div className="mhk-row">
                <label className="mhk-field">
                  <span className="mhk-field-label">Depth</span>
                  <input
                    className="mhk-input"
                    type="number"
                    min={1}
                    max={6}
                    value={depth}
                    onChange={(event) => {
                      setShowFullGraph(false);
                      setDepthOverride(normalizeDepth(Number(event.target.value)));
                    }}
                  />
                </label>
                <label className="mhk-field">
                  <span className="mhk-field-label">Limit</span>
                  <input
                    className="mhk-input"
                    type="number"
                    min={1}
                    placeholder="250"
                    value={limit === null ? '' : String(limit)}
                    onChange={(event) => {
                      setShowFullGraph(false);
                      const nextValue = event.target.value.trim();
                      setLimitOverride(
                        nextValue.length === 0 ? null : normalizeLimit(Number(nextValue)),
                      );
                    }}
                  />
                </label>
              </div>
              <p className="mhk-hint">
                Default rule follows ArangoDB graphV2: start from a root node, use depth-limited
                local expansion first, and only load the full graph via an explicit action.
              </p>
              <div className="mhk-button-row">
                <button type="button" className="mhk-button-ghost" onClick={resetWindow}>
                  Reset window
                </button>
                {allowLoadFullGraph ? (
                  <button
                    type="button"
                    className="mhk-button-danger"
                    onClick={() => setShowLoadFullGraphDialog(true)}
                  >
                    Load full graph
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {showSearch ? (
            <div className="mhk-section">
              <h2 className="mhk-section-title">Search current nodes</h2>
              <div className="mhk-row">
                <label className="mhk-field">
                  <span className="mhk-field-label">Current dataset only</span>
                  <select
                    className="mhk-select"
                    aria-label="Search current nodes"
                    value={searchTargetId}
                    onChange={(event) => setRawSearchTargetId(event.target.value)}
                  >
                    <option value="">Select a visible node</option>
                    {searchOptionElements}
                  </select>
                </label>
                <button type="button" className="mhk-button" onClick={applySearchTarget}>
                  Focus
                </button>
              </div>
              <p className="mhk-hint">
                Search follows ArangoDB behavior: only the currently loaded node set is searchable.
              </p>
            </div>
          ) : null}

          <div className="mhk-section">
            <h2 className="mhk-section-title">Selection</h2>
            {selection ? (
              <div className="mhk-detail-card">
                <h3 className="mhk-detail-title">
                  {selection.type === 'entity' ? selection.entity.label : selection.relation.label}
                </h3>
                <div className="mhk-detail-meta">
                  {selection.type === 'entity' ? (
                    <>
                      <div className="mhk-detail-row">
                        <span className="mhk-detail-label">Entity ID</span>
                        <span>{selection.entity.id}</span>
                      </div>
                      <div className="mhk-detail-row">
                        <span className="mhk-detail-label">Kind</span>
                        <span>{selection.entity.kind}</span>
                      </div>
                      <div className="mhk-detail-row">
                        <span className="mhk-detail-label">Weight</span>
                        <span>{formatHypergraphMetadataValue(selection.entity.weight)}</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mhk-detail-row">
                        <span className="mhk-detail-label">Relation ID</span>
                        <span>{selection.relation.id}</span>
                      </div>
                      <div className="mhk-detail-row">
                        <span className="mhk-detail-label">Members</span>
                        <span>{selection.relation.entityIds.length}</span>
                      </div>
                      <div className="mhk-detail-row">
                        <span className="mhk-detail-label">Weight</span>
                        <span>{formatHypergraphMetadataValue(selection.relation.weight)}</span>
                      </div>
                    </>
                  )}
                  {metadataRows.map((row) => (
                    <div key={row.key} className="mhk-detail-row">
                      <span className="mhk-detail-label">{row.key}</span>
                      <span>{row.value}</span>
                    </div>
                  ))}
                </div>
                {selection.type === 'entity' && onExpandAsEgo ? (
                  <div className="mhk-button-row">
                    <button
                      type="button"
                      className="mhk-button-ghost"
                      onClick={() => onExpandAsEgo(selection.entity.label)}
                    >
                      Expand as ego
                    </button>
                    <button
                      type="button"
                      className="mhk-button-ghost"
                      onClick={() => {
                        setShowFullGraph(false);
                        setRootOverride(selection.entity.id);
                      }}
                    >
                      Set as root
                    </button>
                  </div>
                ) : null}
                {selection.type === 'relation' && selectedRelationNeighbors.length > 0 ? (
                  <div className="mhk-related-list">
                    <div className="mhk-related-title">Connected entities</div>
                    <div className="mhk-related-chips">
                      {selectedRelationNeighbors.map((entity) => (
                        <span key={entity.id} className="mhk-related-chip">
                          {entity.label}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="mhk-section-text">
                Click or right-click a node or edge to inspect it. Canvas right-click exposes the
                same target-specific split ArangoDB uses: node, edge, or background.
              </p>
            )}
            <div className="mhk-button-row">
              <button type="button" className="mhk-button-ghost" onClick={clearSelection}>
                Clear selection
              </button>
              <button
                type="button"
                className="mhk-button-ghost"
                onClick={() => canvasRef.current?.fitView()}
              >
                Fit view
              </button>
            </div>
          </div>
        </aside>

        <div className="mhk-canvas-region">
          <div className="mhk-top-bar">
            <div className="mhk-top-bar-group">
              <div className="mhk-pill">{visGraph.nodes.length} nodes</div>
              <div className="mhk-pill">{visGraph.edges.length} edges</div>
              <div className="mhk-pill">
                {showFullGraph ? 'Full graph' : `Depth ${visGraph.requestedDepth}`}
              </div>
              {visGraph.requestedLimit !== null && !showFullGraph ? (
                <div className="mhk-pill">Limit {visGraph.requestedLimit}</div>
              ) : null}
              {visGraph.truncated ? <div className="mhk-pill">Truncated</div> : null}
            </div>

            <div className="mhk-top-bar-group">
              <select
                className="mhk-toolbar-select"
                value={layout}
                aria-label="Graph layout"
                onChange={(event) => {
                  const nextLayout = event.target.value as MaterialsHypergraphVisLayout;
                  setLayoutOverride(nextLayout);
                  canvasRef.current?.setLayout(nextLayout);
                }}
              >
                <option value="forceAtlas2">Force layout</option>
                <option value="hierarchical">Hierarchy</option>
              </select>
              <button
                type="button"
                className="mhk-toolbar-button"
                onClick={() => canvasRef.current?.startLayout()}
              >
                Start layout
              </button>
              <button
                type="button"
                className="mhk-toolbar-button"
                onClick={() => canvasRef.current?.stopLayout()}
              >
                Freeze
              </button>
              <button
                type="button"
                className="mhk-toolbar-button"
                onClick={() => {
                  canvasRef.current?.downloadPng();
                }}
              >
                Screenshot
              </button>
              <button
                type="button"
                className="mhk-toolbar-button"
                onClick={() => {
                  void canvasRef.current?.toggleFullscreen();
                }}
              >
                Fullscreen
              </button>
            </div>

            {showSelectionSummary && selection ? (
              <div className="mhk-selection-summary">
                <div className="mhk-selection-body">
                  <div className="mhk-selection-eyebrow">
                    {selection.type === 'entity' ? 'Entity' : 'Relation'}
                  </div>
                  <div className="mhk-selection-title">
                    {selection.type === 'entity'
                      ? selection.entity.label
                      : selection.relation.label}
                  </div>
                  <div className="mhk-selection-meta">{getSelectionMeta(selection)}</div>
                </div>
                <button type="button" className="mhk-button-ghost" onClick={clearSelection}>
                  Clear
                </button>
              </div>
            ) : null}
          </div>

          {visGraph.nodes.length === 0 ? (
            <div className="mhk-empty-state">No graph nodes available for the current window.</div>
          ) : (
            <CanvasComponent
              ref={canvasRef}
              graph={visGraph}
              theme={theme}
              layout={layout}
              layoutEngine={layoutEngine}
              showEdgeArrows={showEdgeArrows}
              showHoverEmphasis={showHoverEmphasis}
              className="mhk-canvas"
              focusEntityId={selectedEntityId}
              focusRelationId={selectedRelationId}
              onSelectEntityId={(entityId) => {
                selectEntity(entityId);
              }}
              onSelectRelationId={(relationId) => {
                selectRelation(relationId);
              }}
              onContextEntity={setContextEntity}
              onCanvasAction={onCanvasAction}
              onLayoutChange={setLayoutOverride}
            />
          )}

          {contextEntity ? (
            <div
              ref={contextMenuRef}
              className="mhk-context-menu"
              style={{ left: Math.max(12, contextEntity.x), top: Math.max(12, contextEntity.y) }}
            >
              <div className="mhk-context-header">
                {contextEntity.target === 'canvas'
                  ? 'Canvas'
                  : contextEntity.target === 'membership'
                    ? 'Edge'
                    : contextEntity.target}
              </div>
              {contextEntity.target === 'entity' ? (
                <>
                  <button
                    type="button"
                    className="mhk-context-button"
                    onClick={() => handleContextAction('center')}
                  >
                    <span>Use as local root</span>
                    <span>{contextEntity.entityId}</span>
                  </button>
                  <button
                    type="button"
                    className="mhk-context-button"
                    onClick={() => handleContextAction('focus')}
                  >
                    <span>Focus entity</span>
                    <span>{contextEntity.entityId}</span>
                  </button>
                  <button
                    type="button"
                    className="mhk-context-button"
                    onClick={() => {
                      onCanvasAction?.({
                        type: 'expand-entity',
                        entityId: contextEntity.entityId,
                      });
                      closeContextMenu();
                    }}
                  >
                    <span>Expand entity</span>
                    <span>API</span>
                  </button>
                </>
              ) : null}
              {contextEntity.target === 'canvas' ? (
                <>
                  <button
                    type="button"
                    className="mhk-context-button"
                    onClick={() => {
                      onCanvasAction?.({
                        type: 'create-entity',
                        x: contextEntity.x,
                        y: contextEntity.y,
                      });
                      closeContextMenu();
                    }}
                  >
                    <span>Create entity</span>
                    <span>API</span>
                  </button>
                  <button
                    type="button"
                    className="mhk-context-button"
                    onClick={() => {
                      onCanvasAction?.({
                        type: 'create-relation',
                        x: contextEntity.x,
                        y: contextEntity.y,
                      });
                      closeContextMenu();
                    }}
                  >
                    <span>Create relation</span>
                    <span>API</span>
                  </button>
                </>
              ) : null}
              {contextEntity.target === 'relation' || contextEntity.target === 'membership' ? (
                <button
                  type="button"
                  className="mhk-context-button"
                  onClick={() => handleContextAction('focus')}
                >
                  <span>Focus relation</span>
                  <span>{contextEntity.relationId}</span>
                </button>
              ) : null}
              {contextEntity.target === 'entity' ? (
                <button
                  type="button"
                  className="mhk-context-button"
                  onClick={() => {
                    onCanvasAction?.({
                      type: 'delete-entity',
                      entityId: contextEntity.entityId,
                    });
                    closeContextMenu();
                  }}
                >
                  <span>Delete entity</span>
                  <span>API</span>
                </button>
              ) : null}
              {contextEntity.target === 'relation' || contextEntity.target === 'membership' ? (
                <button
                  type="button"
                  className="mhk-context-button"
                  onClick={() => {
                    onCanvasAction?.({
                      type: 'delete-relation',
                      relationId: contextEntity.relationId,
                      entityId:
                        contextEntity.target === 'membership' ? contextEntity.entityId : undefined,
                    });
                    closeContextMenu();
                  }}
                >
                  <span>Delete relation</span>
                  <span>API</span>
                </button>
              ) : null}
              <button
                type="button"
                className="mhk-context-button"
                onClick={() => handleContextAction('fit')}
              >
                <span>Fit current graph</span>
                <span>View</span>
              </button>
              <button
                type="button"
                className="mhk-context-button"
                onClick={() => handleContextAction('clear')}
              >
                <span>Clear selection</span>
                <span>Esc</span>
              </button>
              {allowLoadFullGraph && !showFullGraph ? (
                <button
                  type="button"
                  className="mhk-context-button"
                  onClick={() => handleContextAction('loadFull')}
                >
                  <span>Load full graph</span>
                  <span>Risk</span>
                </button>
              ) : null}
            </div>
          ) : null}

          {showLoadFullGraphDialog ? (
            <div className="mhk-dialog-backdrop">
              <div className="mhk-dialog">
                <h3 className="mhk-dialog-title">Load full graph</h3>
                <p className="mhk-dialog-text">
                  This follows ArangoDB&apos;s warning model. If no limit is set, the result set can
                  become too large for interactive exploration. Use this only when the current graph
                  is known to stay at a manageable size.
                </p>
                <div className="mhk-button-row">
                  <button
                    type="button"
                    className="mhk-button-danger"
                    onClick={confirmLoadFullGraph}
                  >
                    Continue
                  </button>
                  <button
                    type="button"
                    className="mhk-button-ghost"
                    onClick={() => setShowLoadFullGraphDialog(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
