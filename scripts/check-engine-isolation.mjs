import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');

const NO_VIS_ENTRIES = ['index.js', 'sigma.js', 'core.js'];
const NO_SIGMA_ENTRIES = ['vis.js', 'core.js'];
const NO_REACT_ENTRIES = ['core.js'];

const REQUIRED_WORKER_FILES = [
  'modules/materials/hypergraph-sigma/sigmaPhysics.worker.js',
  'modules/materials/hypergraph-vis/layout.worker.js',
];

function collectReachableFiles(entryName, ext = '.js') {
  const visited = new Set();
  const queue = [entryName];

  while (queue.length > 0) {
    const rel = queue.shift();
    if (!rel || visited.has(rel)) continue;
    const abs = path.join(distDir, rel);
    if (!fs.existsSync(abs)) continue;
    visited.add(rel);
    const code = fs.readFileSync(abs, 'utf8');
    const re =
      ext === '.d.ts'
        ? /(?:from\s*["']|import\s*\(\s*["'])(\.\.?\/[^"']+)["']/g
        : /(?:from\s*["']|import\s*\(\s*["'])(\.\.?\/[^"']+\.js)["']/g;
    const dir = path.posix.dirname(rel);
    for (const match of code.matchAll(re)) {
      let raw = match[1];
      if (ext === '.d.ts' && !raw.endsWith('.d.ts')) {
        raw = raw.replace(/\.js$/, '') + '.d.ts';
      }
      const target = path.posix.normalize(path.posix.join(dir, raw));
      if (!visited.has(target)) {
        queue.push(target);
      }
    }
  }
  return [...visited];
}

function checkForbiddenImport(entry, forbiddenPattern, label, ext = '.js') {
  const files = collectReachableFiles(entry, ext);
  if (files.length === 0) {
    throw new Error(`Missing dist entry: ${entry}`);
  }
  const violations = [];
  for (const file of files) {
    const code = fs.readFileSync(path.join(distDir, file), 'utf8');
    if (forbiddenPattern.test(code)) {
      violations.push(file);
    }
  }
  if (violations.length > 0) {
    throw new Error(
      `Engine isolation violation: ${entry} pulls in ${label} via: ${violations.join(', ')}`,
    );
  }
}

const VIS_IMPORT_RE =
  /(?:from\s*["']vis-(?:network|data)(?:\/[^"']*)?["']|import\s*\(\s*["']vis-(?:network|data)(?:\/[^"']*)?["'])/;
const SIGMA_IMPORT_RE =
  /(?:from\s*["'](?:sigma|graphology)(?:\/[^"']*)?["']|import\s*\(\s*["'](?:sigma|graphology)(?:\/[^"']*)?["'])/;
const REACT_IMPORT_RE =
  /(?:from\s*["']react(?:-dom)?(?:\/[^"']*)?["']|import\s*\(\s*["']react(?:-dom)?(?:\/[^"']*)?["'])/;

for (const entry of NO_VIS_ENTRIES) {
  checkForbiddenImport(entry, VIS_IMPORT_RE, 'vis-network/vis-data', '.js');
  checkForbiddenImport(
    entry.replace(/\.js$/, '.d.ts'),
    VIS_IMPORT_RE,
    'vis-network/vis-data',
    '.d.ts',
  );
}

for (const entry of NO_SIGMA_ENTRIES) {
  checkForbiddenImport(entry, SIGMA_IMPORT_RE, 'sigma/graphology', '.js');
  checkForbiddenImport(
    entry.replace(/\.js$/, '.d.ts'),
    SIGMA_IMPORT_RE,
    'sigma/graphology',
    '.d.ts',
  );
}

for (const entry of NO_REACT_ENTRIES) {
  checkForbiddenImport(entry, REACT_IMPORT_RE, 'react', '.js');
  checkForbiddenImport(entry.replace(/\.js$/, '.d.ts'), REACT_IMPORT_RE, 'react', '.d.ts');
}

for (const workerRel of REQUIRED_WORKER_FILES) {
  const abs = path.join(distDir, workerRel);
  if (!fs.existsSync(abs)) {
    throw new Error(`Missing compiled Web Worker entry in dist: ${workerRel}`);
  }
}

console.log(
  `Engine & worker isolation PASS: verified ${NO_VIS_ENTRIES.length} non-vis entries, ${NO_SIGMA_ENTRIES.length} non-sigma entries, ${NO_REACT_ENTRIES.length} zero-React entries (.js & .d.ts), and ${REQUIRED_WORKER_FILES.length} worker bundles.`,
);
