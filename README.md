# @zetamat-ai/matsci-hypergraph-kit

[English](./README.md) | [简体中文](./README.zh-CN.md)

High-performance React materials science knowledge hypergraph visualization toolkit. It ships **two strictly isolated rendering engines** behind one unified bipartite hypergraph data contract and workbench UI:

- **Sigma.js v4 WebGL2 Engine (`/` default & `/sigma` — Recommended)**: Single-program WebGL2 7-shape 2D SDF shaders (`circle`, `square`, `rectangle`, `diamond`, `triangle`, `hexagon`, `star`), screen-pixel anti-aliased ring borders, GLSL `pathVisContinuous` 45°-chamfer curved edges, and a zero-GC flat-CSR Barnes-Hut `forceAtlas2Based` Web Worker with a **3-hop + 300px localized elastic drag envelope** — sustaining **60–120 FPS at 5,000+ nodes and 12,000+ edges**.
- **vis-network Canvas 2D Engine (`/vis` — Coexisting Compatibility)**: Canvas 2D immediate-mode renderer with optional Web Worker force layout, retained for inside-box multi-line text wrapping, dashed borders, and drop-in legacy workflows.
- **Zero-Renderer Core (`/core`)**: Framework-agnostic & DOM-free data sanitization, BFS local-window graph builder, FNV-1a deterministic seeding, WCAG 2.1 contrast arithmetic, and Unicode codepoint-safe label fitting.

## Install Only What You Use

All rendering engines (`sigma`, `graphology`, `vis-network`, `vis-data`) are declared as **optional `peerDependencies`**, and both ESM `.js` bundles and `.d.ts` declarations are verified for zero cross-engine leakage.

| Subpath Imported                                                  | Required Peer Dependencies                   | Not Needed                      |
| ----------------------------------------------------------------- | -------------------------------------------- | ------------------------------- |
| `@zetamat-ai/matsci-hypergraph-kit` or `/sigma` (**Recommended**) | `react` `react-dom` `sigma` `graphology`     | `vis-network`, `vis-data`       |
| `@zetamat-ai/matsci-hypergraph-kit/vis`                           | `react` `react-dom` `vis-network` `vis-data` | `sigma`, `graphology`           |
| `@zetamat-ai/matsci-hypergraph-kit/core`                          | _(none)_                                     | `react`, `sigma`, `vis-network` |

```bash
# Recommended: Sigma.js v4 WebGL2 engine
pnpm add @zetamat-ai/matsci-hypergraph-kit react react-dom sigma graphology

# Internal @gnosys mirror registry consumers:
# pnpm add @gnosys/matsci-hypergraph-kit react react-dom sigma graphology
```

Import the scoped stylesheet once in your host application:

```ts
import '@zetamat-ai/matsci-hypergraph-kit/style.css';
```

## Quick Start

```tsx
import {
  MaterialsHypergraphSigmaViewer,
  type MaterialsHypergraphData,
} from '@zetamat-ai/matsci-hypergraph-kit';
import '@zetamat-ai/matsci-hypergraph-kit/style.css';

const data: MaterialsHypergraphData = {
  entities: [
    { id: 'mat-fapbi3', label: 'FAPbI3', kind: 'material', weight: 18 },
    { id: 'mat-sno2', label: 'SnO2 ETL', kind: 'material', weight: 12 },
    { id: 'proc-spin', label: 'Two-step spin-coating', kind: 'method', weight: 10 },
  ],
  relations: [
    {
      id: 'stack-1',
      label: 'n-i-p Perovskite Stack',
      kind: 'stack',
      entityIds: ['mat-fapbi3', 'mat-sno2', 'proc-spin'],
      weight: 6,
    },
  ],
};

export function KnowledgeGraphView() {
  return (
    <MaterialsHypergraphSigmaViewer
      data={data}
      theme="light"
      initialRootEntityId="mat-fapbi3"
      defaultDepth={3}
      defaultLimit={600}
      showEdgeArrows
    />
  );
}
```

## Engine Comparison (Sigma.js v4 vs vis-network)

| Dimension               | `/sigma` (Default & Recommended)                                                                                  | `/vis` (Compatibility)                                                                   |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| **Rendering pipeline**  | WebGL2 GPU instanced 7-shape 2D SDF + `pathVisContinuous` GLSL curved edges                                       | Canvas 2D CPU immediate-mode full-scene redraw                                           |
| **Scale & FPS**         | **300 – 10,000+ nodes**; **60–120 FPS** at 5,000 nodes / 12,000 edges (`O(0)` pan/zoom, `O(1)` hover)             | Smooth under **≤ 300–500 nodes**; frame drops above ~1,000 nodes / 2,500 edges           |
| **Memory & GC**         | Flat `Int32Array` CSR adjacency + pooled `Float64Array`/`Int32Array` Barnes-Hut quadtree (~2.5× lower JS heap)    | Higher `vis-data` `DataSet` & per-item JS object overhead                                |
| **Physics & drag feel** | Barnes-Hut `forceAtlas2Based` Worker + **3-hop & 300px localized drag envelope** (distant clusters stay anchored) | Main-thread `forceAtlas2Based` or optional `layoutEngine="worker"`                       |
| **Visual trade-offs**   | Labels render `below` glyphs with automatic grid density culling (`labelDensity`); solid rings only               | Supports multi-line text wrapped _inside_ variable-width `box` shapes and `borderDashes` |

Both engines share identical Props and imperative `ref` handles (`zoomIn`, `zoomOut`, `fitView`, `focusEntity`, `focusRelation`, `clearSelection`, `capturePng`, `downloadPng`, `toggleFullscreen`, `startLayout`, `stopLayout`, `setLayout`), enabling 1-line engine switching.

## Dual Registry Publishing (`@zetamat-ai` & `@gnosys`)

- **Public npm (`@zetamat-ai/matsci-hypergraph-kit`)**: `pnpm release:publish:npm`
- **Internal mirror (`@gnosys/matsci-hypergraph-kit`)**: copy `.env.publish.example` to `.env.publish.local` (`MIRROR_SCOPE=@gnosys`) and run `pnpm release:publish:mirror`.

## Toolchain & Verification

Built with **Vite+ (`vp`)** and **Storybook 11**:

```bash
pnpm install
pnpm storybook        # Interactive Storybook 11 showcase & split benchmark (port 6009)
pnpm exec vp check    # Oxfmt + Oxlint
pnpm typecheck        # TypeScript strict check
pnpm build            # vp pack ESM + .d.ts + dist/style.css
pnpm check:isolation  # Transitive ESM & .d.ts engine isolation audit
pnpm publint          # Package export contract check
pnpm check            # Full verification pipeline
```

## License

[MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE)
