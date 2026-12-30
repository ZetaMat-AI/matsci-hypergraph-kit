import type { Meta, StoryObj } from '@storybook/react-vite';

import { MaterialsHypergraphVisViewer } from '../vis';
import { sampleDeviceDatabaseHypergraph } from './fixtures/sampleDeviceDatabaseHypergraph';
import { sampleMaterialsHypergraph } from './fixtures/sampleMaterialsHypergraph';

const meta = {
  title: 'vis-network (Compatibility)/MaterialsHypergraphVisViewer',
  component: MaterialsHypergraphVisViewer,
  parameters: {
    layout: 'fullscreen',
  },
} satisfies Meta<typeof MaterialsHypergraphVisViewer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DefaultNativePhysics: Story = {
  args: {
    data: sampleMaterialsHypergraph,
    theme: 'light',
    minHeightPx: 720,
    layoutEngine: 'native',
  },
};

export const WorkerLayoutEngine: Story = {
  args: {
    data: sampleDeviceDatabaseHypergraph,
    theme: 'light',
    minHeightPx: 760,
    initialRootEntityId: 'mat-mapbi3-cl',
    defaultDepth: 3,
    defaultLimit: 180,
    layoutEngine: 'worker',
  },
};

export const DarkTheme: Story = {
  args: {
    data: sampleDeviceDatabaseHypergraph,
    theme: 'dark',
    minHeightPx: 760,
    initialRootEntityId: 'mat-mapbi3-cl',
    defaultDepth: 3,
    defaultLimit: 180,
    layoutEngine: 'worker',
  },
};
