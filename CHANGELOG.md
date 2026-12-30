# Changelog

All notable changes to `@zetamat-ai/matsci-hypergraph-kit` are documented in this file.

## 0.1.1 - 2026-12-30

Package: `@zetamat-ai/matsci-hypergraph-kit`

- Verify GitHub Actions OIDC Trusted Publishing and enable automated GitHub Pages Storybook 11 deployment.

## 0.1.0 - 2026-12-30

Package: `@zetamat-ai/matsci-hypergraph-kit`

- Initial standalone open-source & dual-registry (`@zetamat-ai` / `@gnosys`) release extracted from `gnosys-materials-ui` on Vite+ (`vp`) and Storybook 11.
- Set Sigma.js v4 WebGL2 7-shape SDF + `pathVisContinuous` curved-edge shader + flat-CSR Barnes-Hut `forceAtlas2Based` Worker (with 3-hop & 300px localized elastic drag envelope) as the recommended default engine (`.` and `./sigma`).
- Retained strictly isolated `vis-network` Canvas 2D compatibility engine under `./vis` and zero-renderer pure data/graph utilities under `./core`.
