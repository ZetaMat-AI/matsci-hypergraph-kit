import type {
  HypergraphEntity,
  HypergraphRelation,
  MaterialsHypergraphData,
} from '../../modules/materials/hypergraph';

/**
 * Deterministic synthetic knowledge-graph generator mirroring `semanta-web`'s
 * fine-grained PSPP materials knowledge graph:
 *
 * - 7 semantic shapes & palette entries (`device` diamond, `layer` box,
 *   `procedure` triangle, `material` dot, `performance` star,
 *   `hyperedge` square/box, `canonical` hexagon)
 * - Scale-free hub distribution (canonical materials & methods shared across
 *   many paper devices, plus local layer/procedure/performance chains)
 */

const CANONICAL_MATERIALS = [
  'FAPbI3',
  'MAPbI3',
  'Cs0.05FA0.85MA0.10Pb(I0.95Br0.05)3',
  'Spiro-OMeTAD',
  'SnO2',
  'TiO2',
  'NiOx',
  'PTAA',
  'MeO-2PACz',
  'Me-4PACz',
  'PC61BM',
  'C60',
  'BCP',
  'ITO',
  'FTO',
  'Au',
  'Ag',
  'MACl',
  'PEAI',
  'Li-TFSI',
  'tBP',
  'DMF',
  'DMSO',
  'Chlorobenzene',
] as const;

const LAYER_ROLES = ['ETL', 'Absorber', 'Passivation', 'HTL', 'Electrode'] as const;
const PROCEDURES = [
  'Spin-coating',
  'Two-step annealing',
  'Thermal evaporation',
  'SAM treatment',
] as const;

const PALETTE = {
  device: '#2563EB',
  layer: '#F59E0B',
  procedure: '#16A34A',
  material: '#7C3AED',
  performance: '#DC2626',
  canonical: '#64748B',
} as const;

export function buildSyntheticKnowledgeHypergraph(
  targetNodeCount: number,
): MaterialsHypergraphData {
  const entities: HypergraphEntity[] = [];
  const relations: HypergraphRelation[] = [];

  // 1. Canonical hub nodes (`hexagon`) shared across papers
  const canonicalCount = Math.min(
    CANONICAL_MATERIALS.length,
    Math.max(12, Math.floor(targetNodeCount / 40)),
  );
  for (let index = 0; index < canonicalCount; index += 1) {
    const name = CANONICAL_MATERIALS[index % CANONICAL_MATERIALS.length] ?? `Material-${index}`;
    entities.push({
      id: `canon:${index}`,
      label: `${name} (Canonical)`,
      kind: 'material',
      color: PALETTE.canonical,
      shape: 'hexagon',
      size: 24,
      weight: 26,
    });
  }

  // Each paper cluster creates ~9 entity nodes + 3 relation nodes (~12 runtime graph nodes)
  const remainingBudget = Math.max(24, targetNodeCount - canonicalCount);
  const paperCount = Math.max(3, Math.round(remainingBudget / 12));

  for (let paper = 0; paper < paperCount; paper += 1) {
    const deviceId = `dev:${paper}`;
    const perfId = `perf:${paper}`;
    const pce = (17.2 + ((paper * 19) % 86) * 0.1).toFixed(1);

    entities.push({
      id: deviceId,
      label: `Device #${paper + 1} (n-i-p)`,
      kind: 'architecture',
      color: PALETTE.device,
      shape: 'diamond',
      size: 26,
      weight: 24,
    });

    entities.push({
      id: perfId,
      label: `PCE ${pce}%`,
      kind: 'performance',
      color: PALETTE.performance,
      shape: 'star',
      size: 20,
      weight: 18,
    });

    const stackMembers: string[] = [deviceId, perfId];
    const layerCount = 3 + (paper % 2);

    for (let lIdx = 0; lIdx < layerCount; lIdx += 1) {
      const role = LAYER_ROLES[(paper + lIdx) % LAYER_ROLES.length] ?? 'Layer';
      const layerId = `layer:${paper}:${lIdx}`;
      const procId = `proc:${paper}:${lIdx}`;
      const matId = `mat:${paper}:${lIdx}`;
      const canonHubId = `canon:${(paper * 3 + lIdx * 5) % canonicalCount}`;
      const canonName =
        CANONICAL_MATERIALS[(paper * 3 + lIdx * 5) % CANONICAL_MATERIALS.length] ?? 'Perovskite';
      const procName = PROCEDURES[(paper + lIdx) % PROCEDURES.length] ?? 'Deposition';

      entities.push({
        id: layerId,
        label: `${role} · ${canonName}`,
        kind: 'layer',
        color: PALETTE.layer,
        shape: 'box',
        size: 18,
        weight: 16,
      });

      entities.push({
        id: procId,
        label: `${procName} (${90 + ((paper + lIdx) % 6) * 15}C)`,
        kind: 'method',
        color: PALETTE.procedure,
        shape: 'triangle',
        size: 17,
        weight: 14,
      });

      if (lIdx % 2 === 0) {
        entities.push({
          id: matId,
          label: `${canonName} precursor`,
          kind: 'material',
          color: PALETTE.material,
          shape: 'dot',
          size: 16,
          weight: 14,
        });
      }

      stackMembers.push(layerId);

      relations.push({
        id: `rel-layer:${paper}:${lIdx}`,
        label: `${role} 工艺超边 #${paper + 1}-${lIdx + 1}`,
        kind: 'layer',
        entityIds:
          lIdx % 2 === 0 ? [layerId, procId, matId, canonHubId] : [layerId, procId, canonHubId],
        weight: 4,
      });
    }

    relations.push({
      id: `rel-stack:${paper}`,
      label: `器件堆叠 · Paper-${1000 + paper}`,
      kind: 'stack',
      entityIds: stackMembers,
      weight: stackMembers.length,
    });
  }

  return { entities, relations };
}
