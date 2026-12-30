# Contributing to @zetamat-ai/matsci-hypergraph-kit

[English](./CONTRIBUTING.md) | [中文](./CONTRIBUTING.zh-CN.md)

Thank you for contributing to `@zetamat-ai/matsci-hypergraph-kit`!

## Development Setup

- Node.js `^20.19.0` or `^22.12.0`
- `pnpm` (`11.x`)

```bash
pnpm install
pnpm storybook        # Storybook 11 showcase & engine comparison (port 6009)
pnpm check            # vp check + typecheck + test + build + check:isolation + publint
```

## Architecture Guardrails

1. **Strict Engine Isolation**:
   - `.` and `./sigma` must never import `vis-network` or `vis-data` (runtime or `.d.ts`).
   - `./vis` must never import `sigma` or `graphology` (runtime or `.d.ts`).
   - `./core` must never import `react`, `react-dom`, `sigma`, `graphology`, `vis-network`, or `vis-data`.
2. **Scoped Styling**: Use `.mhk-*` classes and `--mhk-*` CSS custom properties in `src/styles/index.css`; do not introduce global CSS resets or heavy UI frameworks.
3. **Zero-GC Hot Loops**: Keep Barnes-Hut quadtree pools and CSR adjacency buffers allocation-free inside physics Worker ticks.

## License

Contributions are licensed under the [MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE).
