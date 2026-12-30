import type { Preview } from '@storybook/react-vite';
import '../src/styles/index.css';

const preview: Preview = {
  parameters: {
    layout: 'fullscreen',
    options: {
      storySort: {
        order: [
          'Sigma WebGL2 (Recommended)',
          'Engine Comparison & Stress',
          'vis-network (Compatibility)',
        ],
      },
    },
  },
};

export default preview;
