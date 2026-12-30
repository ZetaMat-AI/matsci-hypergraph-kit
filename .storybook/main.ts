import type { StorybookConfig } from '@storybook/react-vite';

const excludeBenchmarks = process.env.STORYBOOK_EXCLUDE_BENCHMARKS === '1';

const config: StorybookConfig = {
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
