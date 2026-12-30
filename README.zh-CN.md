<img src="https://raw.githubusercontent.com/ZetaMat-AI/matsci-hypergraph-kit/main/docs/assets/logo.svg" width="52" height="52" align="left" alt="@zetamat-ai/matsci-hypergraph-kit logo" />

# @zetamat-ai/matsci-hypergraph-kit

[简体中文](./README.zh-CN.md) · [English](./README.md)

[![npm](https://img.shields.io/npm/v/%40zetamat-ai%2Fmatsci-hypergraph-kit?style=flat-square)](https://www.npmjs.com/package/@zetamat-ai/matsci-hypergraph-kit)
[![Storybook](https://img.shields.io/badge/Storybook-Live%20Demo-ff4785?style=flat-square)](https://zetamat-ai.github.io/matsci-hypergraph-kit/)
[![CI](https://img.shields.io/github/actions/workflow/status/ZetaMat-AI/matsci-hypergraph-kit/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/ZetaMat-AI/matsci-hypergraph-kit/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-MITNC--1.0-dc2626?style=flat-square)](./LICENSE)

面向材料科学知识图谱与多元关系探索的高性能 **React** 超图组件库，默认采用 **Sigma.js v4 WebGL2** SDF 着色器与 Barnes-Hut Web Worker 物理引擎，并提供 **vis-network** 兼容子路径。

- **在线演示与同屏压测**：https://zetamat-ai.github.io/matsci-hypergraph-kit/ · **AI 索引**：[llms.txt](https://zetamat-ai.github.io/matsci-hypergraph-kit/llms.txt)

## 核心特性

- **WebGL2 7 形状 SDF 渲染（默认推荐）**：单 Shader Program 合批 7 种几何、像素级内外环与 45° 导角连续曲线，在 **5,000–10,000+ 节点**下保持 **60–120 FPS**。
- **3 跳局部弹性拖拽物理**：扁平 CSR Barnes-Hut `forceAtlas2Based` Worker 搭配 3 跳 + 300px 局部拖拽包络，拉拽单点时相连超边自然跟随、远端簇锚定不乱。
- **按需安装零冗余依赖**：各子路径 `.js` 与 `.d.ts` 严格隔离，用哪套组件只装哪套依赖。
- **开箱即用图谱工作台**：内置根实体局部 BFS 窗口、当前窗口搜索、1 跳邻域锁定高亮、亮/暗主题、PNG 导出与右键业务菜单。

## 安装

```bash
# 推荐：安装默认 Sigma.js v4 WebGL2 方案依赖
pnpm add @zetamat-ai/matsci-hypergraph-kit sigma graphology

# 若使用 vis-network 兼容子路径 (/vis)：
# pnpm add @zetamat-ai/matsci-hypergraph-kit vis-network vis-data
```

Peer 依赖：`react >=18 <20`、`react-dom >=18 <20`，以及对应子路径的渲染引擎。

## 快速上手

```tsx
import {
  MaterialsHypergraphSigmaViewer,
  type MaterialsHypergraphData,
} from '@zetamat-ai/matsci-hypergraph-kit';
import '@zetamat-ai/matsci-hypergraph-kit/style.css';

const data: MaterialsHypergraphData = {
  entities: [
    { id: 'fapbi3', label: 'FAPbI3', kind: 'material', weight: 18 },
    { id: 'sno2', label: 'SnO2 传输层', kind: 'material', weight: 12 },
    { id: 'spin', label: '两步旋涂', kind: 'method', weight: 10 },
  ],
  relations: [
    {
      id: 'stack-1',
      label: 'n-i-p 器件堆栈',
      kind: 'stack',
      entityIds: ['fapbi3', 'sno2', 'spin'],
    },
  ],
};

export function KnowledgeGraphView() {
  return <MaterialsHypergraphSigmaViewer data={data} defaultDepth={3} defaultLimit={600} />;
}
```

## 子路径与方案对比

| 子路径                                             | 引擎与适用场景                                                                                     | 所需 Peer                 |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------- |
| `@zetamat-ai/matsci-hypergraph-kit`（或 `/sigma`） | **官方推荐**：`MaterialsHypergraphSigmaViewer` / `Canvas`（300–10,000+ 节点，WebGL2 高帧率低内存） | `sigma`, `graphology`     |
| `@zetamat-ai/matsci-hypergraph-kit/vis`            | 兼容方案：`MaterialsHypergraphVisViewer` / `Canvas`（≤ 500 节点，支持 `box` 框内换行与虚线边框）   | `vis-network`, `vis-data` |
| `@zetamat-ai/matsci-hypergraph-kit/core`           | 零 React 数据清洗、局部 BFS 构图、确定性播种、WCAG 对比度与文本截断                                | 无                        |
| `@zetamat-ai/matsci-hypergraph-kit/style.css`      | `.mhk-*` 作用域样式表（支持 `light` / `dark`）                                                     | 无                        |

两套方案共享完全一致的 Props 与命令式 `ref` Handle，替换导入路径即可一行切换。

## ZetaMat-AI MatSci 开源矩阵与协议

- [`@zetamat-ai/matsci-crystal-viewer-kit`](https://github.com/ZetaMat-AI/matsci-crystal-viewer-kit) — 3D 晶体结构与声子动画查看器
- [`@zetamat-ai/matsci-plot-kit`](https://github.com/ZetaMat-AI/matsci-plot-kit) — 能带/态密度、声子谱、力学极坐标、光学谱与多元相图
- [`@zetamat-ai/matsci-device-viewer-kit`](https://github.com/ZetaMat-AI/matsci-device-viewer-kit) — 3D 多层薄膜与光电器件叠层结构查看器
- [`@zetamat-ai/matsci-search-periodic-kit`](https://github.com/ZetaMat-AI/matsci-search-periodic-kit) — 交互式元素周期表与材料搜索栏

详见 [贡献指南](./CONTRIBUTING.zh-CN.md) 与 [CHANGELOG.md](./CHANGELOG.md)。基于 [MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE) 开源。
