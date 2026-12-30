export const ALL_ENTITY_KINDS = new Set([
  'material',
  'architecture',
  'method',
  'solvent',
  'antisolvent',
  'additive',
  'annealing',
  'other',
]);

export const KIND_LABEL: Record<string, string> = {
  material: '材料',
  architecture: '架构',
  method: '工艺方法',
  solvent: '溶剂',
  antisolvent: '反溶剂',
  additive: '添加剂',
  annealing: '退火条件',
  other: '其他',
};

export const ENTITY_COLOR: Record<string, string> = {
  material: '#3563E9',
  architecture: '#EB7B18',
  method: '#169B62',
  solvent: '#C9485B',
  antisolvent: '#7B61FF',
  additive: '#8A5A44',
  annealing: '#D54CB3',
  other: '#5B6B82',
};
