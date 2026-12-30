import type { HypergraphEntity, HypergraphRelation, MaterialsHypergraphData } from './types';
import { ALL_ENTITY_KINDS } from './constants';

export function formatHypergraphMetadataValue(value: unknown, emptyText = '—'): string {
  if (Array.isArray(value)) {
    const compactValues = value.filter(
      (item) => item !== null && item !== undefined && item !== '',
    );
    if (compactValues.length === 0) return emptyText;
    if (compactValues.length > 6) {
      return `${compactValues.slice(0, 6).join(', ')} ... (${compactValues.length})`;
    }
    return compactValues.join(', ');
  }

  if (value === null || value === undefined || value === '') return emptyText;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function getFocusedMaterialsHypergraphData(
  data: MaterialsHypergraphData,
  selectedEntityId: string | null,
  selectedRelationId: string | null,
): MaterialsHypergraphData {
  if (!selectedEntityId && !selectedRelationId) return data;

  if (selectedRelationId) {
    const relation = data.relations.find((item) => item.id === selectedRelationId);
    if (!relation) return data;

    const visibleEntityIds = new Set(relation.entityIds);
    return {
      entities: data.entities.filter((entity) => visibleEntityIds.has(entity.id)),
      relations: [relation],
    };
  }

  if (!selectedEntityId) return data;

  const relatedRelations = data.relations.filter((relation) =>
    relation.entityIds.includes(selectedEntityId),
  );

  if (relatedRelations.length === 0) {
    return {
      entities: data.entities.filter((entity) => entity.id === selectedEntityId),
      relations: [],
    };
  }

  const visibleEntityIds = new Set<string>([selectedEntityId]);
  for (const relation of relatedRelations) {
    for (const entityId of relation.entityIds) {
      visibleEntityIds.add(entityId);
    }
  }

  return {
    entities: data.entities.filter((entity) => visibleEntityIds.has(entity.id)),
    relations: relatedRelations,
  };
}

const sanitizedDataCache = new WeakMap<MaterialsHypergraphData, MaterialsHypergraphData>();

export function sanitizeMaterialsHypergraphData(
  data: MaterialsHypergraphData,
): MaterialsHypergraphData {
  const cached = sanitizedDataCache.get(data);
  if (cached) return cached;

  const entityIds = new Set<string>();
  const entities: HypergraphEntity[] = [];
  for (const entity of data.entities) {
    if (typeof entity.id === 'string' && entity.id.trim().length > 0 && !entityIds.has(entity.id)) {
      entityIds.add(entity.id);
      entities.push(entity);
    }
  }

  const relations: HypergraphRelation[] = [];
  for (const relation of data.relations) {
    const seenMembers = new Set<string>();
    const normalizedEntityIds: string[] = [];
    for (const entityId of relation.entityIds) {
      if (typeof entityId === 'string' && entityIds.has(entityId) && !seenMembers.has(entityId)) {
        seenMembers.add(entityId);
        normalizedEntityIds.push(entityId);
      }
    }

    if (relation.kind === 'cooccurrence') {
      if (normalizedEntityIds.length !== 2) continue;
    } else if (normalizedEntityIds.length === 0) {
      continue;
    }

    relations.push({ ...relation, entityIds: normalizedEntityIds });
  }

  const sanitized: MaterialsHypergraphData = { entities, relations };
  sanitizedDataCache.set(data, sanitized);
  return sanitized;
}

export function filterMaterialsHypergraphDataByEntityKinds(
  data: MaterialsHypergraphData,
  visibleEntityKinds: ReadonlySet<string>,
): MaterialsHypergraphData {
  if (visibleEntityKinds.size === ALL_ENTITY_KINDS.size) {
    return data;
  }

  const visibleIds = new Set(
    data.entities
      .filter((entity) => visibleEntityKinds.has(entity.kind))
      .map((entity) => entity.id),
  );

  const relations: HypergraphRelation[] = [];
  for (const relation of data.relations) {
    const nextEntityIds = relation.entityIds.filter((entityId) => visibleIds.has(entityId));
    if (nextEntityIds.length === 0) continue;
    relations.push({
      ...relation,
      entityIds: nextEntityIds,
    });
  }

  return {
    entities: data.entities.filter((entity) => visibleIds.has(entity.id)),
    relations,
  };
}

export function hasEntitySelection(data: MaterialsHypergraphData, entityId: string | null) {
  if (!entityId) return false;
  return data.entities.some((entity) => entity.id === entityId);
}

export function hasRelationSelection(data: MaterialsHypergraphData, relationId: string | null) {
  if (!relationId) return false;
  return data.relations.some((relation) => relation.id === relationId);
}
