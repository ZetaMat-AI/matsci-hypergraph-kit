<img src="https://raw.githubusercontent.com/ZetaMat-AI/matsci-hypergraph-kit/main/docs/assets/logo.svg" width="52" height="52" align="left" alt="@zetamat-ai/matsci-hypergraph-kit logo" />

# @zetamat-ai/matsci-hypergraph-kit

[English](./README.md) · [简体中文](./README.zh-CN.md)

[![npm](https://img.shields.io/npm/v/%40zetamat-ai%2Fmatsci-hypergraph-kit?style=flat-square)](https://www.npmjs.com/package/@zetamat-ai/matsci-hypergraph-kit)
[![Storybook](https://img.shields.io/badge/Storybook-Live%20Demo-ff4785?style=flat-square)](https://zetamat-ai.github.io/matsci-hypergraph-kit/)
[![CI](https://img.shields.io/github/actions/workflow/status/ZetaMat-AI/matsci-hypergraph-kit/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/ZetaMat-AI/matsci-hypergraph-kit/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-MITNC--1.0-dc2626?style=flat-square)](./LICENSE)

High-performance **React** materials knowledge hypergraph toolkit with **Sigma.js v4 WebGL2** SDF shaders, Barnes-Hut ForceAtlas2 Web Worker physics, and optional **vis-network** compatibility.

- **Live Demo & Split Benchmark**: https://zetamat-ai.github.io/matsci-hypergraph-kit/ · **AI Agents**: [llms.txt](https://zetamat-ai.github.io/matsci-hypergraph-kit/llms.txt)

## Highlights

- **WebGL2 7-Shape SDF Engine (Recommended Default)**: Single GPU shader program rendering 7 crisp shapes, pixel-accurate ring borders, and 45°-chamfer continuous curves at **60–120 FPS** up to **5,000–10,000+ nodes**.
- **Elastic 3-Hop Worker Physics**: Flat-CSR Barnes-Hut `forceAtlas2Based` Worker with a localized 3-hop + 300px drag envelope so pulling one node tugs connected hyperedges without collapsing distant clusters.
- **Install Only What You Use**: Optional peer dependencies and verified `.js` / `.d.ts` isolation across `/` (`/sigma`), `/vis`, and zero-React `/core`.
- **Full Graph Workbench**: Built-in depth/limit BFS windowing, node search, 1-hop selection emphasis, dark/light themes, PNG export, and context-menu actions.

## Installation

```bash
# Recommended: Sigma.js v4 WebGL2 engine
pnpm add @zetamat-ai/matsci-hypergraph-kit sigma graphology

# Or for the vis-network Canvas 2D compatibility engine (/vis):
# pnpm add @zetamat-ai/matsci-hypergraph-kit vis-network vis-data
```

Peer dependencies: `react >=18 <20`, `react-dom >=18 <20`, plus the optional engine peers for your chosen subpath.

## Quick Start

```tsx
import {
  MaterialsHypergraphSigmaViewer,
  type MaterialsHypergraphData,
} from '@zetamat-ai/matsci-hypergraph-kit';
import '@zetamat-ai/matsci-hypergraph-kit/style.css';

const data: MaterialsHypergraphData = {
  entities: [
    { id: 'fapbi3', label: 'FAPbI3', kind: 'material', weight: 18 },
    { id: 'sno2', label: 'SnO2 ETL', kind: 'material', weight: 12 },
    { id: 'spin', label: 'Two-step spin-coating', kind: 'method', weight: 10 },
  ],
  relations: [
    { id: 'stack-1', label: 'n-i-p Stack', kind: 'stack', entityIds: ['fapbi3', 'sno2', 'spin'] },
  ],
};

export function KnowledgeGraphView() {
  return <MaterialsHypergraphSigmaViewer data={data} defaultDepth={3} defaultLimit={600} />;
}
```

## Subpaths & Engine Guide

| Subpath                                           | Engine & Exports                                                                                                                         | Required Peers            |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `@zetamat-ai/matsci-hypergraph-kit` (or `/sigma`) | **Recommended**: `MaterialsHypergraphSigmaViewer`, `MaterialsHypergraphSigmaCanvas`, graph builders (300–10,000+ nodes, WebGL2)          | `sigma`, `graphology`     |
| `@zetamat-ai/matsci-hypergraph-kit/vis`           | Compatibility: `MaterialsHypergraphVisViewer`, `MaterialsHypergraphVisCanvas` (≤ 500 nodes, inside-`box` text wrapping & dashed borders) | `vis-network`, `vis-data` |
| `@zetamat-ai/matsci-hypergraph-kit/core`          | Zero-React data sanitization, BFS window builder, deterministic seeding, WCAG contrast & label truncation                                | None                      |
| `@zetamat-ai/matsci-hypergraph-kit/style.css`     | Scoped `.mhk-*` stylesheet (`light` & `dark` themes)                                                                                     | None                      |

Both engines share identical Props and imperative `ref` handles (`fitView`, `focusEntity`, `downloadPng`, `startLayout`, `stopLayout`, `setLayout`) for 1-line switching.

## ZetaMat-AI MatSci Ecosystem & License

- [`@zetamat-ai/matsci-crystal-viewer-kit`](https://github.com/ZetaMat-AI/matsci-crystal-viewer-kit) — 3D crystal structure & phonon animation viewer
- [`@zetamat-ai/matsci-plot-kit`](https://github.com/ZetaMat-AI/matsci-plot-kit) — Band/DOS, phonon, polar mechanical, optical & 2D/3D phase diagrams
- [`@zetamat-ai/matsci-device-viewer-kit`](https://github.com/ZetaMat-AI/matsci-device-viewer-kit) — 3D layered thin-film & optoelectronic device stack viewer
- [`@zetamat-ai/matsci-search-periodic-kit`](https://github.com/ZetaMat-AI/matsci-search-periodic-kit) — Interactive periodic table & materials search bar

See [CONTRIBUTING.md](./CONTRIBUTING.md) and [CHANGELOG.md](./CHANGELOG.md). Licensed under [MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE).
