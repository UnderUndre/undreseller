import {
  CATALOG_ENTITY_ORDER,
  type CatalogEntityType,
  type CatalogImportEntities,
  type CatalogRowIssue,
} from './types'

export interface TempRefRegistry {
  defined: Map<string, { entity: CatalogEntityType; rowIndex: number; key: string }>
  errors: CatalogRowIssue[]
  orderedEntities: CatalogEntityType[]
}

/**
 * Validates `tempRef` declarations and cross-entity references in a `CatalogImportPlan`,
 * enforcing acyclic DAG semantics and canonical entity dependency order:
 * `categories -> media -> resources -> products -> weekly-hours -> availability-exceptions -> membership-plans`.
 */
export function validateTempRefGraph(entities: CatalogImportEntities): TempRefRegistry {
  const defined = new Map<string, { entity: CatalogEntityType; rowIndex: number; key: string }>()
  const errors: CatalogRowIssue[] = []
  const adjacency = new Map<string, Set<string>>()

  // 1. Collect all defined tempRefs
  for (const entity of CATALOG_ENTITY_ORDER) {
    const rows = entities[entity] as Array<Record<string, unknown>> | undefined
    if (!rows) continue

    rows.forEach((row, rowIndex) => {
      const tempRef = typeof row.tempRef === 'string' ? row.tempRef.trim() : ''
      if (!tempRef) return

      const key =
        (typeof row.slug === 'string' && row.slug) ||
        (typeof row.title === 'string' && row.title) ||
        (typeof row.name === 'string' && row.name) ||
        tempRef

      if (defined.has(tempRef)) {
        errors.push({
          entity,
          rowIndex,
          key,
          field: 'tempRef',
          code: 'DUPLICATE_KEY_IN_PLAN',
          message: `Duplicate tempRef "${tempRef}" declared in plan`,
        })
      } else {
        defined.set(tempRef, { entity, rowIndex, key })
        adjacency.set(tempRef, new Set())
      }
    })
  }

  // 2. Validate outgoing tempRef references
  const products = entities.products ?? []
  products.forEach((row, rowIndex) => {
    const key = row.slug || row.title || `product#${rowIndex}`
    const refs = row.categoryRefs ?? []
    for (const ref of refs) {
      const target = defined.get(ref)
      if (!target || target.entity !== 'categories') {
        errors.push({
          entity: 'products',
          rowIndex,
          key,
          field: 'categoryRefs',
          code: 'UNRESOLVED_TEMP_REF',
          message: `Unresolved category tempRef "${ref}"`,
        })
      } else if (row.tempRef && adjacency.has(row.tempRef)) {
        adjacency.get(row.tempRef)!.add(ref)
      }
    }
  })

  const weeklyHours = entities['weekly-hours'] ?? []
  weeklyHours.forEach((row, rowIndex) => {
    const key = row.resourceRef || row.resourceName || `weekly-hours#${rowIndex}`
    if (row.resourceRef) {
      const target = defined.get(row.resourceRef)
      if (!target || target.entity !== 'resources') {
        errors.push({
          entity: 'weekly-hours',
          rowIndex,
          key,
          field: 'resourceRef',
          code: 'UNRESOLVED_TEMP_REF',
          message: `Unresolved resource tempRef "${row.resourceRef}"`,
        })
      } else if (row.tempRef && adjacency.has(row.tempRef)) {
        adjacency.get(row.tempRef)!.add(row.resourceRef)
      }
    }
  })

  const exceptions = entities['availability-exceptions'] ?? []
  exceptions.forEach((row, rowIndex) => {
    const key = `${row.resourceRef || row.resourceName || 'resource'}:${row.date}`
    if (row.resourceRef) {
      const target = defined.get(row.resourceRef)
      if (!target || target.entity !== 'resources') {
        errors.push({
          entity: 'availability-exceptions',
          rowIndex,
          key,
          field: 'resourceRef',
          code: 'UNRESOLVED_TEMP_REF',
          message: `Unresolved resource tempRef "${row.resourceRef}"`,
        })
      } else if (row.tempRef && adjacency.has(row.tempRef)) {
        adjacency.get(row.tempRef)!.add(row.resourceRef)
      }
    }
  })

  // 3. Cycle detection (DFS 3-color) on tempRef graph
  const state = new Map<string, 0 | 1 | 2>() // 0=unvisited, 1=visiting, 2=visited
  const cycleNodes = new Set<string>()

  const dfs = (node: string): void => {
    state.set(node, 1)
    for (const next of adjacency.get(node) ?? []) {
      const nextState = state.get(next) ?? 0
      if (nextState === 1 || next === node) {
        cycleNodes.add(node)
        cycleNodes.add(next)
      } else if (nextState === 0) {
        dfs(next)
      }
    }
    state.set(node, 2)
  }

  for (const node of adjacency.keys()) {
    if ((state.get(node) ?? 0) === 0) {
      dfs(node)
    }
  }

  for (const node of cycleNodes) {
    const info = defined.get(node)
    if (info) {
      errors.push({
        entity: info.entity,
        rowIndex: info.rowIndex,
        key: info.key,
        field: 'tempRef',
        code: 'CYCLIC_TEMP_REF',
        message: `Cyclic tempRef dependency involving "${node}"`,
      })
    }
  }

  return {
    defined,
    errors,
    orderedEntities: [...CATALOG_ENTITY_ORDER],
  }
}
