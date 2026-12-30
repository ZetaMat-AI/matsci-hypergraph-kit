import { addons } from 'storybook/manager-api';
import { create } from 'storybook/theming/create';

addons.setConfig({
  theme: create({
    base: 'light',
    brandTitle: 'MatSci Hypergraph Kit',
    brandImage: './brand.svg',
    brandUrl: 'https://github.com/ZetaMat-AI/matsci-hypergraph-kit',
    brandTarget: '_blank',
  }),
});
