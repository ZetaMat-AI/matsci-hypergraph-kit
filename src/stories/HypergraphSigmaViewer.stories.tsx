import type { Meta, StoryObj } from '@storybook/react-vite';

import { MaterialsHypergraphSigmaViewer } from '../sigma';
import { sampleDeviceDatabaseHypergraph } from './fixtures/sampleDeviceDatabaseHypergraph';
import { sampleMaterialsHypergraph } from './fixtures/sampleMaterialsHypergraph';
import { buildSyntheticKnowledgeHypergraph } from './fixtures/syntheticKnowledgeGraph';

const synthetic800 = buildSyntheticKnowledgeHypergraph(800);
const synthetic2500 = buildSyntheticKnowledgeHypergraph(2500);

const meta = {
  title: 'Sigma WebGL2 (Recommended)/MaterialsHypergraphSigmaViewer',
  component: MaterialsHypergraphSigmaViewer,
  parameters: {
    layout: 'fullscreen',
  },
} satisfies Meta<typeof MaterialsHypergraphSigmaViewer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DefaultLight: Story = {
  args: {
    data: sampleMaterialsHypergraph,
    theme: 'light',
    minHeightPx: 720,
  },
};

export const DarkTheme: Story = {
  args: {
    data: sampleMaterialsHypergraph,
    theme: 'dark',
    minHeightPx: 720,
  },
};

export const PerovskiteDeviceDatabase: Story = {
  args: {
    data: sampleDeviceDatabaseHypergraph,
    theme: 'light',
    minHeightPx: 780,
    initialRootEntityId: 'mat-mapbi3-cl',
    defaultDepth: 3,
    defaultLimit: 180,
    allowLoadFullGraph: true,
  },
};

export const LargeKnowledgeGraph800Nodes: Story = {
  args: {
    data: synthetic800,
    theme: 'light',
    minHeightPx: 780,
    initialRootEntityId: 'canon:0',
    defaultDepth: 4,
    defaultLimit: 900,
    title: 'PSPP Materials Knowledge Graph (800 Nodes)',
    subtitle: 'Sigma.js v4 WebGL2 7 SDF shapes + 3-hop elastic drag envelope',
  },
};

export const StressKnowledgeGraph2500NodesDark: Story = {
  args: {
    data: synthetic2500,
    theme: 'dark',
    minHeightPx: 800,
    initialRootEntityId: 'canon:0',
    defaultDepth: 6,
    defaultLimit: 2600,
    title: 'PSPP Knowledge Graph Stress (2,500+ Nodes)',
    subtitle: 'Barnes-Hut Worker ForceAtlas2 + O(0) pan/zoom + O(1) hover',
  },
};
