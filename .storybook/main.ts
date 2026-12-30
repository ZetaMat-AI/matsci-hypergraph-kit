import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StorybookConfig } from '@storybook/react-vite';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const excludeBenchmarks = process.env.STORYBOOK_EXCLUDE_BENCHMARKS === '1';

const config: StorybookConfig = {
  staticDirs: [path.resolve(currentDir, 'public')],
  stories: excludeBenchmarks
    ? ['../src/stories/!(*Benchmark*).stories.@(ts|tsx)']
    : ['../src/**/*.stories.@(ts|tsx)'],
  addons: [],
  framework: '@storybook/react-vite',
  async viteFinal(viteConfig) {
    return {
      ...viteConfig,
      define: {
        ...viteConfig.define,
        global: 'globalThis',
      },
      worker: {
        ...viteConfig.worker,
        format: 'es',
      },
    };
  },
};

export default config;
