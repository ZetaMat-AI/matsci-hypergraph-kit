import type { MaterialsHypergraphData } from '../../modules/materials/hypergraph';

export const sampleMaterialsHypergraph: MaterialsHypergraphData = {
  entities: [
    {
      id: 'mat-perovskite',
      label: 'FA/Cs 钙钛矿',
      kind: 'material',
      weight: 14,
      metadata: { family: 'Perovskite', formula: 'FA0.85Cs0.15Pb(I0.9Br0.1)3' },
    },
    {
      id: 'mat-ptaa',
      label: 'PTAA',
      kind: 'material',
      weight: 8,
      metadata: { role: 'HTL' },
    },
    {
      id: 'mat-pc61bm',
      label: 'PC61BM',
      kind: 'material',
      weight: 7,
      metadata: { role: 'ETL' },
    },
    {
      id: 'arch-nip',
      label: 'n-i-p 架构',
      kind: 'architecture',
      weight: 10,
    },
    {
      id: 'solv-dmf',
      label: 'DMF',
      kind: 'solvent',
      weight: 9,
    },
    {
      id: 'solv-dmso',
      label: 'DMSO',
      kind: 'solvent',
      weight: 9,
    },
    {
      id: 'anti-cb',
      label: '氯苯',
      kind: 'antisolvent',
      weight: 7,
    },
    {
      id: 'method-spin',
      label: '旋涂',
      kind: 'method',
      weight: 12,
    },
    {
      id: 'anneal-100c',
      label: '100°C / 10 min',
      kind: 'annealing',
      weight: 6,
    },
    {
      id: 'add-mai',
      label: 'MAI 添加剂',
      kind: 'additive',
      weight: 4,
    },
  ],
  relations: [
    {
      id: 'rel-stack-1',
      label: '高效率 PSC 体系 A',
      entityIds: ['mat-perovskite', 'mat-ptaa', 'mat-pc61bm', 'arch-nip'],
      weight: 12,
      metadata: { pce: '24.1%', source: 'Nature Energy' },
    },
    {
      id: 'rel-process-1',
      label: '前驱液工艺 A',
      entityIds: ['mat-perovskite', 'solv-dmf', 'solv-dmso', 'method-spin', 'anti-cb'],
      weight: 10,
      metadata: { note: '二步反溶剂滴加' },
    },
    {
      id: 'rel-anneal-1',
      label: '退火窗口 A',
      entityIds: ['mat-perovskite', 'anneal-100c', 'add-mai'],
      weight: 7,
    },
  ],
};
