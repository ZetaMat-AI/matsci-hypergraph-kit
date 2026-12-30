# 贡献指南（@zetamat-ai/matsci-hypergraph-kit）

[中文](./CONTRIBUTING.zh-CN.md) | [English](./CONTRIBUTING.md)

感谢你参与 `@zetamat-ai/matsci-hypergraph-kit` 的开发与共建！

## 本地开发

- Node.js `^20.19.0` 或 `^22.12.0`
- `pnpm`（`11.x`）

```bash
pnpm install
pnpm storybook        # 启动 Storybook 11 演示与双引擎同屏压测（端口 6009）
pnpm check            # 一键执行 vp check + typecheck + test + build + check:isolation + publint
```

## 架构守则

1. **严格子路径依赖隔离**：
   - `.` 与 `./sigma` 的 `.js` 与 `.d.ts` 绝不可引用 `vis-network` / `vis-data`。
   - `./vis` 的 `.js` 与 `.d.ts` 绝不可引用 `sigma` / `graphology`。
   - `./core` 保持零 React、零渲染引擎依赖。
2. **作用域样式**：组件工作台样式统一在 `src/styles/index.css` 中使用 `.mhk-*` 前缀与 `--mhk-*` 变量。
3. **热路径零临时对象分配**：Worker 物理步进保持扁平 CSR 与 TypedArray 池化结构，避免大图拖拽产生 GC 抖动。

## 开源协议

提交贡献即表示同意按 [MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE) 授权发布。
