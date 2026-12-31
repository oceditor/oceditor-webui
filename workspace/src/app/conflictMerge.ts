import {
  ENTITY_KIND_TO_COLLECTION,
  diffProject,
  entityLabel,
  type Entity,
  type EntityChangeRecord,
  type EntityDelete,
  type EntityKind,
  type EntityPut,
  type FieldChange,
  type Project,
  type ProjectMetaPatch,
  type Settings
} from '@oceditor/core'

/** 冲突向导里对某个字段（或整条记录）选择的保留侧。 */
export type MergeSide = 'local' | 'remote'

/** 整条记录级别（新增/删除）的伪字段路径。 */
export const RECORD_PATH = '__record__'

export interface ConflictField {
  path: string
  label: string
  base?: string
  local?: string
  remote?: string
  localChanged: boolean
  remoteChanged: boolean
}

export interface ConflictItem {
  id: string
  kind: 'entity' | 'settings' | 'meta'
  entityKind?: EntityKind
  entityId?: string
  label: string
  action: 'added' | 'removed' | 'modified'
  fields: ConflictField[]
  /** 存在本地与远端都改过的字段，必须由用户逐字段选择。 */
  bothChanged: boolean
}

export interface ConflictPlan {
  items: ConflictItem[]
  /** 只有本地改动的字段数。 */
  localOnlyCount: number
  /** 只有远端改动的字段数。 */
  remoteOnlyCount: number
  /** 双方都改了、需要用户决定的字段数。 */
  conflictCount: number
}

export interface ConflictResolution {
  project: Project
  changes: EntityChangeRecord[]
  puts: EntityPut[]
  deletes: EntityDelete[]
  settings?: Partial<Settings>
  projectMeta?: ProjectMetaPatch
}

const ENTITY_KINDS = Object.keys(ENTITY_KIND_TO_COLLECTION) as EntityKind[]
const MAX_FIELD_CHARS = 200

const KIND_LABELS: Record<string, string> = {
  character: '角色',
  worldEntry: '条目',
  relation: '关系',
  event: '事件',
  map: '地图',
  document: '文章',
  work: '作品',
  workNode: '目录/节点',
  currency: '货币',
  chartTemplate: '五维图模板',
  chart: '五维图'
}

const FIELD_LABELS: Record<string, string> = {
  name: '名称',
  title: '标题',
  tagline: '一句话简介',
  summary: '摘要',
  aliases: '别名',
  tags: '标签',
  status: '状态',
  colorKey: '颜色',
  avatarAssetId: '头像',
  gallery: '图集',
  categoryId: '分类',
  parentId: '父级',
  linkedEntityRefs: '关联实体',
  from: '起点',
  to: '终点',
  typeId: '关系类型',
  label: '标签',
  directed: '有向关系',
  notes: '备注',
  strength: '强度',
  date: '日期',
  importance: '重要度',
  entityRefs: '关联实体',
  imageAssetId: '图片',
  width: '宽度',
  height: '高度',
  markers: '标记',
  order: '排序',
  contentText: '正文',
  bioText: '简介正文',
  bodyText: '正文',
  descriptionText: '描述正文',
  kind: '类型',
  description: '简介',
  icon: '图标',
  color: '颜色',
  articleKind: '文章类型',
  views: '视图',
  defaultViewId: '默认视图',
  workId: '所属作品',
  nodeType: '节点类型',
  targetKind: '目标类型',
  targetId: '目标',
  code: '代码',
  symbol: '符号',
  anchors: '锚定',
  customRates: '自定义汇率',
  dimensions: '维度',
  style: '样式',
  templateId: '模板',
  target: '目标',
  values: '数值',
  note: '备注',
  terrain: '地形',
  locale: '语言',
  theme: '主题',
  fieldDefs: '字段定义',
  categories: '分类',
  relationTypes: '关系类型',
  eras: '纪年',
  coverAssetId: '封面'
}

export function displayValue(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === 'object' && item !== null) {
          const record = item as Record<string, unknown>
          if (typeof record.name === 'string') return record.name
          if (typeof record.label === 'string') return record.label
          if (typeof record.title === 'string') return record.title
          return JSON.stringify(item)
        }
        return displayValue(item)
      })
      .join('、')
  }
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/** 统一的值比较：undefined 与 null 视为等同，其余按 JSON 结构比较。 */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if ((a === undefined || a === null) && (b === undefined || b === null)) return true
  try {
    return JSON.stringify(a) === JSON.stringify(b)
  } catch {
    return false
  }
}

function cap(text: string): string {
  return text.length > MAX_FIELD_CHARS ? `${text.slice(0, MAX_FIELD_CHARS)}…` : text
}

function jsonOf(value: unknown): string {
  if (value === undefined) return ''
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function countFromChangeText(text: string | undefined): number | null {
  if (!text) return null
  const match = /^(\d+)\s*项/.exec(text)
  return match ? Number(match[1]) : null
}

/**
 * 单字段三方判定：
 * base 展示值来自本地改动记录（没有记录则等同于本地当前值）；
 * 本地/远端任一与基线不同即视为该侧改过；两侧都改且值不同则必须由用户选择。
 */
function buildField(
  path: string,
  label: string,
  localValue: unknown,
  remoteValue: unknown,
  change: FieldChange | undefined,
  arrayMode: boolean
): ConflictField | null {
  if (jsonOf(localValue) === jsonOf(remoteValue)) return null
  const localText = cap(displayValue(localValue))
  const remoteText = cap(displayValue(remoteValue))
  if (arrayMode) {
    const localCount = Array.isArray(localValue) ? localValue.length : 0
    const remoteCount = Array.isArray(remoteValue) ? remoteValue.length : 0
    const baseCount = countFromChangeText(change?.before)
    if (change && baseCount !== null) {
      const localChanged = localCount !== baseCount
      const remoteChanged = remoteCount !== baseCount
      return {
        path,
        label,
        base: change.before,
        local: localText,
        remote: remoteText,
        localChanged,
        remoteChanged
      }
    }
    if (change) {
      // 没有可解析的项数基线：只要本地改过且两侧不同，就按冲突处理。
      return { path, label, base: change.before, local: localText, remote: remoteText, localChanged: true, remoteChanged: true }
    }
    return { path, label, base: localText, local: localText, remote: remoteText, localChanged: false, remoteChanged: true }
  }

  if (!change) {
    return { path, label, base: localText, local: localText, remote: remoteText, localChanged: false, remoteChanged: true }
  }
  const before = change.before ?? ''
  const words = /^共 (\d+) 字$/.exec(before)
  if (words && typeof localValue === 'string' && typeof remoteValue === 'string') {
    const baseLength = Number(words[1])
    return {
      path,
      label,
      base: before,
      local: localText,
      remote: remoteText,
      localChanged: localValue.length !== baseLength,
      remoteChanged: remoteValue.length !== baseLength
    }
  }
  return {
    path,
    label,
    base: before,
    local: localText,
    remote: remoteText,
    localChanged: localText !== before,
    remoteChanged: remoteText !== before
  }
}

function fieldLabel(kind: EntityKind, key: string, settings?: Settings): string {
  if (key === RECORD_PATH) return '整条记录'
  const def = settings?.fieldDefs.find((item) => item.id === key)
  return FIELD_LABELS[key] ?? def?.label ?? key
}

function entityFields(
  kind: EntityKind,
  localEntity: Record<string, unknown>,
  remoteEntity: Record<string, unknown>,
  change: EntityChangeRecord | undefined,
  settings?: Settings
): ConflictField[] {
  const fields: ConflictField[] = []
  const changeFields = new Map<string, FieldChange>()
  for (const field of change?.fields ?? []) changeFields.set(field.path, field)

  const keys = new Set<string>([...Object.keys(localEntity), ...Object.keys(remoteEntity)])
  for (const key of keys) {
    if (key === 'fields' || key === 'revision' || key === 'updatedAt') continue
    const built = buildField(key, fieldLabel(kind, key, settings), localEntity[key], remoteEntity[key], changeFields.get(key), false)
    if (built) fields.push(built)
  }

  const localFields = (localEntity.fields ?? {}) as Record<string, { value?: unknown }>
  const remoteFields = (remoteEntity.fields ?? {}) as Record<string, { value?: unknown }>
  const fieldIds = new Set([...Object.keys(localFields), ...Object.keys(remoteFields)])
  for (const id of fieldIds) {
    const def = settings?.fieldDefs.find((item) => item.id === id)
    const label = def?.label ?? id
    // 变化记录里自定义字段路径用的是字段标签（fields.<label>），字段值本身按 id 存。
    const changeField = changeFields.get(`fields.${label}`)
    const localValue = localFields[id]?.value
    const remoteValue = remoteFields[id]?.value
    if (jsonOf(localValue) === jsonOf(remoteValue)) continue
    const built = buildField(`fields.${id}`, label, localValue, remoteValue, changeField, false)
    if (built) fields.push(built)
  }
  return fields
}

/** 根据本地未推送改动与远端最新工程，生成冲突对比清单。 */
export function buildConflictPlan(
  local: Project,
  remote: Project,
  changes: EntityChangeRecord[],
  settings?: Settings
): ConflictPlan {
  const items: ConflictItem[] = []
  const changeMap = new Map<string, EntityChangeRecord>()
  for (const record of changes) changeMap.set(`${record.kind}:${record.id}`, record)
  const projectSettings = settings ?? local.settings

  for (const kind of ENTITY_KINDS) {
    const collection = ENTITY_KIND_TO_COLLECTION[kind]
    const localList = ((local.entities as unknown as Record<string, Entity[]>)[collection] ?? []) as Entity[]
    const remoteList = ((remote.entities as unknown as Record<string, Entity[]>)[collection] ?? []) as Entity[]
    const localMap = new Map(localList.map((entity) => [entity.id, entity]))
    const remoteMap = new Map(remoteList.map((entity) => [entity.id, entity]))
    const ids = new Set<string>([...localMap.keys(), ...remoteMap.keys()])
    for (const id of ids) {
      const localEntity = localMap.get(id)
      const remoteEntity = remoteMap.get(id)
      const recordKey = `${kind}:${id}`
      const change = changeMap.get(recordKey)
      const label = `${KIND_LABELS[kind] ?? kind} · ${entityLabel(kind, (localEntity ?? remoteEntity) as Entity)}`
      if (localEntity && remoteEntity) {
        const fields = entityFields(
          kind,
          localEntity as unknown as Record<string, unknown>,
          remoteEntity as unknown as Record<string, unknown>,
          change,
          projectSettings
        )
        if (fields.length === 0) continue
        items.push({
          id: recordKey,
          kind: 'entity',
          entityKind: kind,
          entityId: id,
          label,
          action: 'modified',
          fields,
          bothChanged: fields.some((field) => field.localChanged && field.remoteChanged)
        })
        continue
      }
      if (localEntity && !remoteEntity) {
        const locallyAdded = change?.action === 'added'
        const fields: ConflictField[] = [
          {
            path: RECORD_PATH,
            label: '整条记录',
            local: locallyAdded ? '本地新增' : change ? '本地已修改' : '本地未改动',
            remote: '远端不存在或已删除',
            localChanged: Boolean(change),
            remoteChanged: !locallyAdded
          }
        ]
        items.push({
          id: recordKey,
          kind: 'entity',
          entityKind: kind,
          entityId: id,
          label,
          action: 'added',
          fields,
          bothChanged: !locallyAdded && Boolean(change)
        })
        continue
      }
      if (!localEntity && remoteEntity) {
        const locallyRemoved = change?.action === 'removed'
        const fields: ConflictField[] = [
          {
            path: RECORD_PATH,
            label: '整条记录',
            local: locallyRemoved ? '本地已删除' : '本地不存在',
            remote: '远端仍存在或新增',
            localChanged: locallyRemoved,
            remoteChanged: !locallyRemoved
          }
        ]
        items.push({
          id: recordKey,
          kind: 'entity',
          entityKind: kind,
          entityId: id,
          label,
          action: 'removed',
          fields,
          bothChanged: false
        })
      }
    }
  }

  // 工程设置：按顶层键对比（数组键按项数变化判定远端是否改动）。
  const settingsChange = changeMap.get('settings:settings')
  const settingsFields: ConflictField[] = []
  for (const key of ['locale', 'theme', 'fieldDefs', 'categories', 'relationTypes', 'eras'] as const) {
    const localValue = (local.settings as unknown as Record<string, unknown>)[key]
    const remoteValue = (remote.settings as unknown as Record<string, unknown>)[key]
    const changeField = settingsChange?.fields?.find((field) => field.path === key)
    const built = buildField(
      key,
      FIELD_LABELS[key] ?? key,
      localValue,
      remoteValue,
      changeField,
      Array.isArray(localValue) || Array.isArray(remoteValue)
    )
    if (built) settingsFields.push(built)
  }
  if (settingsFields.length > 0) {
    items.push({
      id: 'settings:settings',
      kind: 'settings',
      label: '工程设置',
      action: 'modified',
      fields: settingsFields,
      bothChanged: settingsFields.some((field) => field.localChanged && field.remoteChanged)
    })
  }

  // 工程元信息：名称 / 简介 / 封面。
  const metaChange = changeMap.get(`meta:${local.id}`) ?? changeMap.get(`meta:${remote.id}`)
  const metaFields: ConflictField[] = []
  for (const key of ['name', 'description', 'coverAssetId'] as const) {
    const localValue = (local as unknown as Record<string, unknown>)[key]
    const remoteValue = (remote as unknown as Record<string, unknown>)[key]
    const changeField = metaChange?.fields?.find((field) => field.path === key)
    const built = buildField(key, FIELD_LABELS[key] ?? key, localValue, remoteValue, changeField, false)
    if (built) metaFields.push(built)
  }
  if (metaFields.length > 0) {
    items.push({
      id: `meta:${local.id}`,
      kind: 'meta',
      label: '工程信息',
      action: 'modified',
      fields: metaFields,
      bothChanged: metaFields.some((field) => field.localChanged && field.remoteChanged)
    })
  }

  let localOnlyCount = 0
  let remoteOnlyCount = 0
  let conflictCount = 0
  for (const item of items) {
    for (const field of item.fields) {
      if (field.localChanged && field.remoteChanged) conflictCount += 1
      else if (field.localChanged) localOnlyCount += 1
      else remoteOnlyCount += 1
    }
  }
  return { items, localOnlyCount, remoteOnlyCount, conflictCount }
}

/** 选择项（字段级）的键。 */
export function choiceKey(itemId: string, path: string): string {
  return `${itemId}|${path}`
}

/** 字段在用户未手动选择时的默认保留侧；双方都改过则为 null（必须选择）。 */
export function fieldDefaultSide(field: ConflictField): MergeSide | null {
  if (field.localChanged && field.remoteChanged) return null
  if (field.localChanged) return 'local'
  return 'remote'
}

/** 解析出字段的最终保留侧：用户选择优先，否则按默认。 */
export function resolveFieldSide(field: ConflictField, itemId: string, choices: Record<string, MergeSide>): MergeSide | null {
  return choices[choiceKey(itemId, field.path)] ?? fieldDefaultSide(field)
}

/** 一组字段里尚未决定的字段数量。 */
export function countUnresolvedFields(
  fields: ConflictField[],
  itemId: string,
  choices: Record<string, MergeSide>
): number {
  let count = 0
  for (const field of fields) {
    if (resolveFieldSide(field, itemId, choices) === null) count += 1
  }
  return count
}

/** 尚未决定的字段数量。 */
export function countUnresolved(plan: ConflictPlan, choices: Record<string, MergeSide>): number {
  let count = 0
  for (const item of plan.items) {
    count += countUnresolvedFields(item.fields, item.id, choices)
  }
  return count
}

export const ARTICLE_CONFLICT_ITEM_ID = 'article'

/** 文章级冲突计划：字段模型与项目级共用 ConflictField，选择键为 article|<key>。 */
export interface ArticleConflictPlan {
  fields: ConflictField[]
  localOnlyCount: number
  remoteOnlyCount: number
  conflictCount: number
}

/**
 * 按 base / local / remote 三方生成文章字段冲突计划。
 * 只遍历本地改动过的字段（远端其他字段会作为合并基底原样保留）。
 */
export function buildArticleConflictPlan(
  baseEntity: Record<string, unknown>,
  localFields: Record<string, unknown>,
  remoteEntity: Record<string, unknown>,
  labels: Record<string, string> = {}
): ArticleConflictPlan {
  const fields: ConflictField[] = []
  let localOnlyCount = 0
  let remoteOnlyCount = 0
  let conflictCount = 0
  for (const [key, localValue] of Object.entries(localFields)) {
    const baseValue = baseEntity[key]
    const remoteValue = remoteEntity[key]
    const localChanged = !sameJson(localValue, baseValue)
    const remoteChanged = !sameJson(remoteValue, baseValue)
    if (sameJson(localValue, remoteValue)) continue
    fields.push({
      path: key,
      label: labels[key] ?? key,
      base: cap(displayValue(baseValue)),
      local: cap(displayValue(localValue)),
      remote: cap(displayValue(remoteValue)),
      localChanged,
      remoteChanged
    })
    if (localChanged && remoteChanged) conflictCount += 1
    else if (localChanged) localOnlyCount += 1
    else remoteOnlyCount += 1
  }
  return { fields, localOnlyCount, remoteOnlyCount, conflictCount }
}

/**
 * 按字段选择计算需要写回远端基底的文章字段集合。
 * 双方都改过且未选择的字段会抛出带中文说明的错误。
 */
export function applyArticleConflictChoices(
  localFields: Record<string, unknown>,
  plan: ArticleConflictPlan,
  choices: Record<string, MergeSide>
): Record<string, unknown> {
  const setFields: Record<string, unknown> = {}
  for (const field of plan.fields) {
    const side = resolveFieldSide(field, ARTICLE_CONFLICT_ITEM_ID, choices)
    if (side === null) {
      throw new Error(`「${field.label}」在两侧都被修改，请选择保留本地还是远端`)
    }
    if (side !== 'local') continue
    setFields[field.path] = localFields[field.path]
  }
  return setFields
}

function collectionOf(project: Project, kind: EntityKind): Entity[] {
  const collection = ENTITY_KIND_TO_COLLECTION[kind]
  return ((project.entities as unknown as Record<string, Entity[]>)[collection] ??= []) as Entity[]
}

function applyEntityFields(
  merged: Record<string, unknown>,
  localEntity: Record<string, unknown>,
  item: ConflictItem,
  choices: Record<string, MergeSide>
): boolean {
  let touched = false
  const localFields = (localEntity.fields ?? {}) as Record<string, unknown>
  const mergedFields = (merged.fields ?? {}) as Record<string, unknown>
  for (const field of item.fields) {
    const side = resolveFieldSide(field, item.id, choices)
    if (side !== 'local') continue
    if (field.path === RECORD_PATH) {
      touched = true
      continue
    }
    if (field.path.startsWith('fields.')) {
      const targetId = field.path.slice('fields.'.length)
      const entry = localFields[targetId]
      if (entry === undefined) {
        // 本地没有该自定义字段（例如远端新增）：保持远端值
        continue
      }
      mergedFields[targetId] = JSON.parse(JSON.stringify(entry))
      touched = true
      continue
    }
    const value = localEntity[field.path]
    if (value === undefined) delete merged[field.path]
    else merged[field.path] = JSON.parse(JSON.stringify(value))
    touched = true
  }
  if (Object.keys(mergedFields).length > 0) merged.fields = mergedFields
  if (touched) merged.updatedAt = localEntity.updatedAt ?? merged.updatedAt
  return touched
}

/**
 * 以远端工程为底，按用户逐字段选择合成合并结果，并给出相对远端的差异批次与变更记录。
 * 若仍有双方都改过且未选择的字段，抛出带中文说明的错误。
 */
export function applyConflictChoices(
  remote: Project,
  local: Project,
  plan: ConflictPlan,
  choices: Record<string, MergeSide>
): ConflictResolution {
  const unresolved = countUnresolved(plan, choices)
  if (unresolved > 0) throw new Error(`还有 ${unresolved} 处双方都改过的字段没有选择保留哪一份`)

  const merged = structuredClone(remote) as Project
  merged.revision = remote.revision

  for (const item of plan.items) {
    if (item.kind === 'entity' && item.entityKind && item.entityId) {
      const kind = item.entityKind
      const id = item.entityId
      const collection = collectionOf(merged, kind)
      const localCollection = collectionOf(local, kind)
      const remoteCollection = collectionOf(remote, kind)
      const index = collection.findIndex((entity) => entity.id === id)
      const localEntity = localCollection.find((entity) => entity.id === id)
      const remoteEntity = remoteCollection.find((entity) => entity.id === id)
      const recordField = item.fields.find((field) => field.path === RECORD_PATH)
      const recordSide = recordField ? resolveFieldSide(recordField, item.id, choices) : null

      if (recordField) {
        if (!remoteEntity && localEntity && recordSide === 'local') {
          if (index < 0) collection.push(structuredClone(localEntity))
          else collection[index] = structuredClone(localEntity)
        } else if (remoteEntity && !localEntity && recordSide === 'local') {
          if (index >= 0) collection.splice(index, 1)
        }
        continue
      }
      if (!localEntity || !remoteEntity || index < 0) continue
      const mergedRecord = structuredClone(remoteEntity) as unknown as Record<string, unknown>
      applyEntityFields(mergedRecord, localEntity as unknown as Record<string, unknown>, item, choices)
      collection[index] = mergedRecord as unknown as Entity
      continue
    }
    if (item.kind === 'settings') {
      for (const field of item.fields) {
        if (resolveFieldSide(field, item.id, choices) !== 'local') continue
        const key = field.path as keyof Settings
        const localValue = (local.settings as unknown as Record<string, unknown>)[key]
        ;(merged.settings as unknown as Record<string, unknown>)[key] = JSON.parse(JSON.stringify(localValue))
      }
      continue
    }
    if (item.kind === 'meta') {
      const record = merged as unknown as Record<string, unknown>
      const localRecord = local as unknown as Record<string, unknown>
      for (const field of item.fields) {
        if (resolveFieldSide(field, item.id, choices) !== 'local') continue
        const value = localRecord[field.path]
        if (value === undefined || value === null) delete record[field.path]
        else record[field.path] = JSON.parse(JSON.stringify(value))
      }
    }
  }

  // 相对远端的差异批次
  const puts: EntityPut[] = []
  const deletes: EntityDelete[] = []
  for (const kind of ENTITY_KINDS) {
    const collection = ENTITY_KIND_TO_COLLECTION[kind]
    const mergedList = ((merged.entities as unknown as Record<string, Entity[]>)[collection] ?? []) as Entity[]
    const remoteList = ((remote.entities as unknown as Record<string, Entity[]>)[collection] ?? []) as Entity[]
    const remoteMap = new Map(remoteList.map((entity) => [entity.id, entity]))
    const mergedMap = new Map(mergedList.map((entity) => [entity.id, entity]))
    for (const entity of mergedList) {
      const before = remoteMap.get(entity.id)
      if (!before || jsonOf(before) !== jsonOf(entity)) puts.push({ kind, entity })
    }
    for (const entity of remoteList) {
      if (!mergedMap.has(entity.id)) deletes.push({ kind, id: entity.id })
    }
  }

  let settingsPatch: Partial<Settings> | undefined
  for (const key of Object.keys(merged.settings) as Array<keyof Settings>) {
    const localValue = (merged.settings as unknown as Record<string, unknown>)[key]
    const remoteValue = (remote.settings as unknown as Record<string, unknown>)[key]
    if (jsonOf(localValue) !== jsonOf(remoteValue)) {
      settingsPatch ??= {}
      ;(settingsPatch as Record<string, unknown>)[key] = localValue
    }
  }

  let projectMeta: ProjectMetaPatch | undefined
  for (const key of ['name', 'description', 'coverAssetId'] as const) {
    const localValue = (merged as unknown as Record<string, unknown>)[key]
    const remoteValue = (remote as unknown as Record<string, unknown>)[key]
    if (jsonOf(localValue) !== jsonOf(remoteValue)) {
      projectMeta ??= {}
      if (key === 'coverAssetId') projectMeta.coverAssetId = (localValue as string | undefined) ?? null
      else (projectMeta as Record<string, unknown>)[key] = localValue
    }
  }

  const changes = diffProject(remote, merged, merged.settings)
  return {
    project: merged,
    changes,
    puts,
    deletes,
    ...(settingsPatch ? { settings: settingsPatch } : {}),
    ...(projectMeta ? { projectMeta } : {})
  }
}
