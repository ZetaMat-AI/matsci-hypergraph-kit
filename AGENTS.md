# `@zetamat-ai/matsci-hypergraph-kit` Agent Instructions

This repository builds `@zetamat-ai/matsci-hypergraph-kit` (and internal mirror `@gnosys/matsci-hypergraph-kit`), a React materials science knowledge hypergraph visualization library using Vite+ (`vp`) and Storybook 11.

## Non-Negotiable Architecture Rules

1. **Subpath Engine Isolation**:
   - `.` (`src/index.ts`) and `./sigma` (`src/sigma.ts`) MUST NOT import `vis-network` or `vis-data` in runtime JS or rolled `.d.ts`.
   - `./vis` (`src/vis.ts`) MUST NOT import `sigma` or `graphology` in runtime JS or rolled `.d.ts`.
   - `./core` (`src/core.ts`) MUST remain framework-agnostic (no `react`, `sigma`, or `vis-network`).
   - Always run `pnpm check:isolation` after modifying exports or shared types.
2. **Scoped CSS**:
   - All workbench classes live in `src/styles/index.css` under `.mhk-*` / `:where(.mhk-root)` using `--mhk-*` variables (`light` and `dark` themes).
3. **Performance & Memory**:
   - In `hypergraph-sigma`, preserve declarative `matchData` / `matchState` styles (never register `nodeReducer` / `edgeReducer`), `moveNodes` coordinate fast-path updates, flat `Int32Array` CSR adjacency, and pooled Barnes-Hut quadtree arrays.
   - In `hypergraph-vis`, preserve WeakMap-cached commutative dual-hash graph signatures and lazy Set-based neighbour indexing.
4. **Dual-Scope Publishing**:
   - Public npm publishes `@zetamat-ai/matsci-hypergraph-kit`; internal mirror (`pnpm release:publish:mirror`) stages and rewrites scope to `@gnosys/matsci-hypergraph-kit` via `scripts/release.mjs`.

## Verification Commands

- Lint + Format (Vite+): `pnpm exec vp check`
- Typecheck: `pnpm typecheck`
- Build (`vp pack`): `pnpm build`
- Engine & Worker Isolation: `pnpm check:isolation`
- Package Exports Validation: `pnpm publint`
- Storybook 11 Static Build: `pnpm build-storybook`
- All Checks: `pnpm check`
