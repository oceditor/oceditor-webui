import { beforeEach, describe, expect, it } from 'vitest'
import { useProblemsStore, visibleProblems, type ProblemItem } from './problemsStore'
import { locateRoute, problemPathToLocate } from '../lib/locate'

function item(partial: Partial<ProblemItem> & { id: string }): ProblemItem {
  return {
    source: 'data-check',
    projectId: 'prj_a',
    title: '问题',
    severity: 'warning',
    createdAt: 1,
    ...partial
  }
}

describe('问题清单 store', () => {
  beforeEach(() => {
    useProblemsStore.setState({ items: [], ignored: {} })
  })

  it('同来源同工程全量替换，其他来源与工程不受影响', () => {
    const store = useProblemsStore.getState()
    store.replaceSource('data-check', 'prj_a', [item({ id: 'a' }), item({ id: 'b' })])
    store.replaceSource('save-conflict', 'prj_a', [item({ id: 'c', source: 'save-conflict' })])
    store.replaceSource('data-check', 'prj_a', [item({ id: 'b' })])
    const ids = useProblemsStore.getState().items.map((entry) => entry.id).sort()
    expect(ids).toEqual(['b', 'c'])
  })

  it('忽略后不再出现，且重新发布同一来源也不会复活', () => {
    const store = useProblemsStore.getState()
    store.replaceSource('data-check', 'prj_a', [item({ id: 'a' }), item({ id: 'b' })])
    store.ignore('a')
    expect(useProblemsStore.getState().items.map((entry) => entry.id)).toEqual(['b'])
    store.replaceSource('data-check', 'prj_a', [item({ id: 'a' }), item({ id: 'c' })])
    expect(useProblemsStore.getState().items.map((entry) => entry.id)).toEqual(['c'])
  })

  it('清空工程只影响该工程；可见问题会包含无工程归属的全局条目', () => {
    const store = useProblemsStore.getState()
    store.replaceSource('data-check', 'prj_a', [item({ id: 'a' })])
    store.replaceSource('data-check', 'prj_b', [item({ id: 'b', projectId: 'prj_b' })])
    store.replaceSource('save-failure', null, [item({ id: 'g', projectId: undefined })])
    store.clearProject('prj_a')
    const remaining = useProblemsStore.getState().items
    expect(remaining.map((entry) => entry.id).sort()).toEqual(['b', 'g'])
    expect(visibleProblems(remaining, 'prj_b').map((entry) => entry.id).sort()).toEqual(['b', 'g'])
    expect(visibleProblems(remaining, 'prj_a').map((entry) => entry.id)).toEqual(['g'])
  })
})

describe('定位解析', () => {
  it('把数据检查路径解析成实体定位', () => {
    expect(problemPathToLocate('characters.chr_1.avatarAssetId')).toEqual({
      kind: 'entity',
      entityKind: 'character',
      entityId: 'chr_1'
    })
    expect(problemPathToLocate('worldEntries.wld_2.categoryId')).toEqual({
      kind: 'entity',
      entityKind: 'worldEntry',
      entityId: 'wld_2'
    })
    expect(problemPathToLocate('settings.categories')).toEqual({ kind: 'settings' })
    expect(problemPathToLocate('charts.ch_1')).toEqual({ kind: 'entity', entityKind: 'chart', entityId: 'ch_1' })
  })

  it('按实体类型生成路由', () => {
    const project = { id: 'prj_a' }
    expect(locateRoute(project, 'prj_a', { kind: 'entity', entityKind: 'character', entityId: 'chr_1' })).toBe(
      '/p/prj_a/characters/chr_1'
    )
    expect(locateRoute(project, 'prj_a', { kind: 'entity', entityKind: 'worldEntry', entityId: 'wld_2' })).toBe(
      '/p/prj_a/world/wld_2'
    )
    expect(locateRoute(project, 'prj_a', { kind: 'entity', entityKind: 'map', entityId: 'map_1' })).toBe(
      '/p/prj_a/maps/map_1'
    )
    expect(locateRoute(project, 'prj_a', { kind: 'conflict' })).toBe('/p/prj_a/overview')
    expect(locateRoute(project, 'prj_a', { kind: 'settings' })).toBe('/p/prj_a/settings')
  })
})
