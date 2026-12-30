import { useEffect, useMemo, useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';

import {
  MaterialsHypergraphSigmaCanvas,
  buildMaterialsHypergraphSigmaGraph,
  type MaterialsHypergraphSigmaCanvasHandle,
  type MaterialsHypergraphSigmaLayout,
  type MaterialsHypergraphSigmaTheme,
} from '../sigma';
import { MaterialsHypergraphVisCanvas } from '../vis';
import { sampleDeviceDatabaseHypergraph } from './fixtures/sampleDeviceDatabaseHypergraph';
import { sampleMaterialsHypergraph } from './fixtures/sampleMaterialsHypergraph';
import { buildSyntheticKnowledgeHypergraph } from './fixtures/syntheticKnowledgeGraph';

type DatasetKey = 'curated' | 'device' | 'syn800' | 'syn2500' | 'syn5000';
type ModeKey = 'split' | 'sigma' | 'vis';

function EngineComparisonWorkbench({
  initialMode = 'split',
  initialDataset = 'device',
  initialTheme = 'light',
}: {
  initialMode?: ModeKey;
  initialDataset?: DatasetKey;
  initialTheme?: MaterialsHypergraphSigmaTheme;
}) {
  const [mode, setMode] = useState<ModeKey>(initialMode);
  const [datasetKey, setDatasetKey] = useState<DatasetKey>(initialDataset);
  const [theme, setTheme] = useState<MaterialsHypergraphSigmaTheme>(initialTheme);
  const [layout, setLayout] = useState<MaterialsHypergraphSigmaLayout>('forceAtlas2');
  const [showFullGraph, setShowFullGraph] = useState(true);
  const [fps, setFps] = useState(60);

  const sigmaRef = useRef<MaterialsHypergraphSigmaCanvasHandle | null>(null);
  const visRef = useRef<MaterialsHypergraphSigmaCanvasHandle | null>(null);

  useEffect(() => {
    let frames = 0;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      frames += 1;
      if (now - last >= 500) {
        setFps(Math.round((frames * 1000) / (now - last)));
        frames = 0;
        last = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const rawData = useMemo(() => {
    switch (datasetKey) {
      case 'curated':
        return sampleMaterialsHypergraph;
      case 'device':
        return sampleDeviceDatabaseHypergraph;
      case 'syn800':
        return buildSyntheticKnowledgeHypergraph(800);
      case 'syn2500':
        return buildSyntheticKnowledgeHypergraph(2500);
      case 'syn5000':
        return buildSyntheticKnowledgeHypergraph(5000);
    }
  }, [datasetKey]);

  const graph = useMemo(
    () =>
      buildMaterialsHypergraphSigmaGraph(rawData, {
        rootEntityId: null,
        depth: 3,
        limit: 400,
        showFullGraph,
        theme,
      }),
    [rawData, showFullGraph, theme],
  );

  const isDark = theme === 'dark';

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        padding: 16,
        minHeight: '100vh',
        background: isDark ? '#020617' : '#f1f5f9',
        color: isDark ? '#f8fafc' : '#0f172a',
        fontFamily: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, sans-serif',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: '10px 14px',
          borderRadius: 12,
          border: `1px solid ${isDark ? 'rgba(148,163,184,0.24)' : 'rgba(148,163,184,0.35)'}`,
          background: isDark ? 'rgba(15,23,42,0.9)' : '#ffffff',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <strong style={{ fontSize: 14 }}>Engine Benchmark</strong>
          <span
            style={{
              padding: '4px 10px',
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 600,
              background: fps >= 50 ? 'rgba(16,185,129,0.16)' : 'rgba(245,158,11,0.18)',
              color: fps >= 50 ? '#059669' : '#d97706',
            }}
          >
            {fps} FPS
          </span>
          <span style={{ fontSize: 12, opacity: 0.78 }}>
            {graph.nodes.length} nodes / {graph.edges.length} edges
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <select
            aria-label="View mode"
            value={mode}
            onChange={(e) => setMode(e.target.value as ModeKey)}
            style={{ height: 32, borderRadius: 8, padding: '0 8px' }}
          >
            <option value="split">Side-by-Side (Sigma v4 vs vis-network)</option>
            <option value="sigma">Sigma.js v4 Only (WebGL2 Recommended)</option>
            <option value="vis">vis-network Only (Canvas 2D)</option>
          </select>

          <select
            aria-label="Dataset"
            value={datasetKey}
            onChange={(e) => {
              const next = e.target.value as DatasetKey;
              if ((next === 'syn2500' || next === 'syn5000') && mode === 'split') {
                setMode('sigma');
              }
              setDatasetKey(next);
            }}
            style={{ height: 32, borderRadius: 8, padding: '0 8px' }}
          >
            <option value="curated">Curated Perovskite (20 nodes)</option>
            <option value="device">Device Database (48 nodes)</option>
            <option value="syn800">Synthetic Knowledge Graph (~800 nodes)</option>
            <option value="syn2500">Synthetic Stress (~2,500 nodes)</option>
            <option value="syn5000">Extreme Stress (~5,000+ nodes)</option>
          </select>

          <select
            aria-label="Layout"
            value={layout}
            onChange={(e) => setLayout(e.target.value as MaterialsHypergraphSigmaLayout)}
            style={{ height: 32, borderRadius: 8, padding: '0 8px' }}
          >
            <option value="forceAtlas2">ForceAtlas2</option>
            <option value="hierarchical">Hierarchical</option>
          </select>

          <button
            type="button"
            onClick={() => setShowFullGraph((v) => !v)}
            style={{ height: 32, borderRadius: 8, padding: '0 10px', cursor: 'pointer' }}
          >
            {showFullGraph ? 'Full Graph: ON' : 'Windowed (Depth 3)'}
          </button>

          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            style={{ height: 32, borderRadius: 8, padding: '0 10px', cursor: 'pointer' }}
          >
            Theme: {theme}
          </button>

          <button
            type="button"
            onClick={() => {
              sigmaRef.current?.fitView();
              visRef.current?.fitView();
            }}
            style={{ height: 32, borderRadius: 8, padding: '0 10px', cursor: 'pointer' }}
          >
            Fit View
          </button>
        </div>
      </div>

      <div
        style={{
          flex: 1,
          minHeight: 640,
          display: 'grid',
          gridTemplateColumns:
            mode === 'split' ? 'minmax(0, 1fr) minmax(0, 1fr)' : 'minmax(0, 1fr)',
          gap: 12,
        }}
      >
        {mode !== 'vis' ? (
          <div
            style={{
              position: 'relative',
              minHeight: 640,
              borderRadius: 14,
              overflow: 'hidden',
              border: `1px solid ${isDark ? 'rgba(148,163,184,0.24)' : 'rgba(148,163,184,0.35)'}`,
              background: isDark ? '#020617' : '#f8fafc',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 12,
                left: 12,
                zIndex: 5,
                padding: '4px 10px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 600,
                background: isDark ? 'rgba(15,23,42,0.88)' : 'rgba(255,255,255,0.92)',
                border: '1px solid rgba(148,163,184,0.3)',
              }}
            >
              Sigma.js v4 · WebGL2 7 SDF + Barnes-Hut Worker (Recommended)
            </div>
            <MaterialsHypergraphSigmaCanvas
              ref={sigmaRef}
              graph={graph}
              theme={theme}
              layout={layout}
              style={{ height: 640 }}
            />
          </div>
        ) : null}

        {mode !== 'sigma' ? (
          <div
            style={{
              position: 'relative',
              minHeight: 640,
              borderRadius: 14,
              overflow: 'hidden',
              border: `1px solid ${isDark ? 'rgba(148,163,184,0.24)' : 'rgba(148,163,184,0.35)'}`,
              background: isDark ? '#020617' : '#f8fafc',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 12,
                left: 12,
                zIndex: 5,
                padding: '4px 10px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 600,
                background: isDark ? 'rgba(15,23,42,0.88)' : 'rgba(255,255,255,0.92)',
                border: '1px solid rgba(148,163,184,0.3)',
              }}
            >
              vis-network · Canvas 2D (layoutEngine=&quot;worker&quot;)
            </div>
            <MaterialsHypergraphVisCanvas
              ref={visRef}
              graph={graph}
              theme={theme}
              layout={layout}
              layoutEngine="worker"
              style={{ height: 640 }}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

const meta = {
  title: 'Engine Comparison & Stress/SideBySideBenchmark',
  component: EngineComparisonWorkbench,
  parameters: {
    layout: 'fullscreen',
  },
} satisfies Meta<typeof EngineComparisonWorkbench>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SideBySideSigmaVsVis: Story = {
  args: {
    initialMode: 'split',
    initialDataset: 'device',
    initialTheme: 'light',
  },
};

export const Sigma5000NodeExtremeStress: Story = {
  args: {
    initialMode: 'sigma',
    initialDataset: 'syn5000',
    initialTheme: 'light',
  },
};
