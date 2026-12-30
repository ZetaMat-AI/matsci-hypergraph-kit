# @zetamat-ai/matsci-hypergraph-kit

[简体中文](./README.zh-CN.md) | [English](./README.md)

面向材料科学知识图谱、文献挖掘与器件多元关联的高性能 React 超图可视化组件库。在同一套二分超图数据契约与工作台交互外壳下，提供**双向依赖隔离的两套渲染引擎**：

- **Sigma.js v4 WebGL2 引擎（根入口 `/` 默认导出及 `/sigma` — 官方推荐）**：单 Shader Program 合批 7 种精确 2D SDF 节点几何（圆、方、圆角矩形、菱形、三角、六边形、五角星）、屏幕像素级抗锯齿内外环边框、复刻 `vis-network` 45° 导角连续曲线的 `pathVisContinuous` GLSL 着色器，以及基于扁平 CSR `Int32Array` 邻接表与池化 Barnes-Hut 四叉树的 `forceAtlas2Based` Web Worker 物理引擎（含 **3 跳拓扑 + 300px 空间局部弹性拖拽包络**），在 **5,000+ 节点 / 12,000+ 边** 规模下保持 **60–120 FPS**。
- **vis-network Canvas 2D 引擎（`/vis` — 并存兼容方案）**：基于 `vis-network` + `vis-data` 的 Canvas 2D 渲染与可选 Worker 力导向布局，保留对 `box` 框内多行自适应文字包裹与 `borderDashes` 虚线边框的支持。
- **零渲染依赖核心层（`/core`）**：不依赖 React 或任何渲染引擎的数据清洗、局部 BFS 窗口构图、FNV-1a 确定性坐标播种、WCAG 2.1 对比度计算与码点安全文本截断工具。

## 按需安装（用什么组件，只装什么依赖）

所有渲染引擎（`sigma`、`graphology`、`vis-network`、`vis-data`）均配置为**可选 `peerDependencies`**，且 `.js` 产物与 `.d.ts` 类型声明均通过跨引擎零泄漏门禁校验：

| 导入子路径                                                  | 只需安装的依赖                               | 完全不需要安装                  |
| ----------------------------------------------------------- | -------------------------------------------- | ------------------------------- |
| `@zetamat-ai/matsci-hypergraph-kit` 或 `/sigma`（**推荐**） | `react` `react-dom` `sigma` `graphology`     | `vis-network`、`vis-data`       |
| `@zetamat-ai/matsci-hypergraph-kit/vis`                     | `react` `react-dom` `vis-network` `vis-data` | `sigma`、`graphology`           |
| `@zetamat-ai/matsci-hypergraph-kit/core`                    | _(无)_                                       | `react`、`sigma`、`vis-network` |

```bash
# 推荐：仅安装 Sigma.js v4 WebGL2 方案依赖
pnpm add @zetamat-ai/matsci-hypergraph-kit react react-dom sigma graphology

# 内部 @gnosys 镜像源使用方：
# pnpm add @gnosys/matsci-hypergraph-kit react react-dom sigma graphology
```

在宿主应用入口引入一次作用域样式表：

```ts
import '@zetamat-ai/matsci-hypergraph-kit/style.css';
```

## 快速上手

```tsx
import {
  MaterialsHypergraphSigmaViewer,
  type MaterialsHypergraphData,
} from '@zetamat-ai/matsci-hypergraph-kit';
import '@zetamat-ai/matsci-hypergraph-kit/style.css';

export function KnowledgeGraphWorkbench({ data }: { data: MaterialsHypergraphData }) {
  return (
    <MaterialsHypergraphSigmaViewer
      data={data}
      theme="light"
      defaultDepth={3}
      defaultLimit={600}
      showEdgeArrows
    />
  );
}
```

## 双方案优缺点与性能内存对比

| 对比维度             | `/sigma`（默认推荐）                                                                                                 | `/vis`（兼容保留）                                                            |
| -------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **渲染架构**         | WebGL2 GPU 实例化 7 形状 SDF + `pathVisContinuous` 连续导角曲线着色器                                                | Canvas 2D 主线程逐元素即时重绘                                                |
| **推荐规模与帧率**   | **300 – 10,000+ 节点**；5,000 节点 + 12,000 边实测 **60–120 FPS**（平移缩放 `O(0)` JS，悬停 `O(1)`）                 | **≤ 300–500 节点** 流畅；超过 1,000 节点 / 2,500 边后重绘帧率明显下降         |
| **内存占用与 GC**    | 扁平 `Int32Array` CSR 邻接表 + 池化四叉树 + `Float32Array` 帧传输（JS 堆约为 vis 的 **1/3 ~ 1/2.2**，拖拽近似零 GC） | `vis-data` `DataSet` 与内部对象树驻留较高                                     |
| **物理手感与抗坍缩** | 复刻 `forceAtlas2Based` Worker + **3 跳局部弹性拖拽包络**（拉拽单点时相连超边自然跟随，远端社区锚定不乱）            | 原生主线程全局物理（或 `layoutEngine="worker"`）                              |
| **样式边界**         | 标签位于节点正下方并自动按视口网格抽稀防重叠；不支持框内自适应多行包裹与虚线边框                                     | 支持 `box` 框内文字自适应撑开与 `borderDashes` 虚线边框，不占用 WebGL2 上下文 |

## 双域发布（开源 `@zetamat-ai` + 内部 `@gnosys`）

- 发布至开源 npm（`@zetamat-ai/matsci-hypergraph-kit`）：`pnpm release:publish:npm`
- 发布至内部镜像源（`@gnosys/matsci-hypergraph-kit`）：复制 `.env.publish.example` 为 `.env.publish.local`（默认 `MIRROR_SCOPE=@gnosys`），运行 `pnpm release:publish:mirror`。

## 开发与校验（Vite+ `vp` & Storybook 11）

```bash
pnpm install
pnpm storybook        # 启动 Storybook 11 演示与双引擎同屏 FPS 压测台（端口 6009）
pnpm exec vp check    # Oxfmt + Oxlint 检查
pnpm typecheck        # TypeScript 类型检查
pnpm build            # vp pack 构建 ESM、.d.ts、Worker 与 dist/style.css
pnpm check:isolation  # 传递式 ESM 与 .d.ts 跨引擎隔离校验
pnpm publint          # 发包导出契约检查
pnpm check            # 一键全链路门禁校验
```

## 开源协议

[MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE)
