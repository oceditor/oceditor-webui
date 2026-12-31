import { describe, expect, it } from 'vitest'
import { createCharacter, createProject, diffProject, type Project } from '@oceditor/core'
import {
  ARTICLE_CONFLICT_ITEM_ID,
  applyArticleConflictChoices,
  applyConflictChoices,
  buildArticleConflictPlan,
  buildConflictPlan,
  choiceKey,
  countUnresolved,
  displayValue,
  sameJson
} from './conflictMerge'

function setup(): { base: Project; characterId: string } {
  const base = createProject({ name: '星海' })
  const character = createCharacter({ name: '林夏' })
  base.entities.characters.push(character)
  return { base, characterId: character.id }
}

function edit(base: Project, mutate: (project: Project) => void): Project {
  const next = structuredClone(base) as Project
  mutate(next)
  return next
}

describe('项目级冲突三方对比', () => {
  it('仅本地改与仅远端改的字段自动采用改动的一侧', () => {
    const { base, characterId } = setup()
    const local = edit(base, (project) => {
      project.entities.characters[0]!.summary = '本地摘要'
    })
    const remote = edit(base, (project) => {
      project.entities.characters[0]!.tagline = '远端一句话'
      project.revision = 9
    })
    const changes = diffProject(base, local, local.settings)
    const plan = buildConflictPlan(local, remote, changes, local.settings)
    const item = plan.items.find((entry) => entry.entityId === characterId)
    expect(item?.bothChanged).toBe(false)
    expect(plan.conflictCount).toBe(0)
    expect(plan.localOnlyCount).toBe(1)
    expect(plan.remoteOnlyCount).toBe(1)
    expect(countUnresolved(plan, {})).toBe(0)

    const resolution = applyConflictChoices(remote, local, plan, {})
    const merged = resolution.project.entities.characters[0]!
    expect(merged.summary).toBe('本地摘要')
    expect(merged.tagline).toBe('远端一句话')
    expect(resolution.puts).toHaveLength(1)
    expect(resolution.changes.length).toBeGreaterThan(0)
  })

  it('双方改同一字段时必须选择，选择哪一侧就合并成哪一侧', () => {
    const { base } = setup()
    const local = edit(base, (project) => {
      project.entities.characters[0]!.name = '本地名'
    })
    const remote = edit(base, (project) => {
      project.entities.characters[0]!.name = '远端名'
      project.revision = 5
    })
    const changes = diffProject(base, local, local.settings)
    const plan = buildConflictPlan(local, remote, changes, local.settings)
    const item = plan.items[0]!
    expect(item.bothChanged).toBe(true)
    expect(plan.conflictCount).toBe(1)
    expect(countUnresolved(plan, {})).toBe(1)
    expect(() => applyConflictChoices(remote, local, plan, {})).toThrow(/没有选择/)

    const chooseRemote = { [choiceKey(item.id, 'name')]: 'remote' as const }
    expect(applyConflictChoices(remote, local, plan, chooseRemote).project.entities.characters[0]!.name).toBe('远端名')

    const chooseLocal = { [choiceKey(item.id, 'name')]: 'local' as const }
    const resolved = applyConflictChoices(remote, local, plan, chooseLocal)
    expect(resolved.project.entities.characters[0]!.name).toBe('本地名')
    expect(resolved.puts).toHaveLength(1)
  })

  it('本地删除而远端仍存在时默认保留删除，也可改为保留远端', () => {
    const { base, characterId } = setup()
    const local = edit(base, (project) => {
      project.entities.characters = []
    })
    const remote = edit(base, (project) => {
      project.revision = 4
    })
    const changes = diffProject(base, local, local.settings)
    const plan = buildConflictPlan(local, remote, changes, local.settings)
    const item = plan.items.find((entry) => entry.entityId === characterId)
    expect(item?.action).toBe('removed')
    expect(item?.bothChanged).toBe(false)
    expect(countUnresolved(plan, {})).toBe(0)

    const resolved = applyConflictChoices(remote, local, plan, {})
    expect(resolved.project.entities.characters).toHaveLength(0)
    expect(resolved.deletes).toHaveLength(1)
  })

  it('远端删除而本地有修改时按冲突处理：保留本地会恢复记录，采用远端则接受删除', () => {
    const { base } = setup()
    const local = edit(base, (project) => {
      project.entities.characters[0]!.summary = '本地新摘要'
    })
    const remote = edit(base, (project) => {
      project.entities.characters = []
      project.revision = 6
    })
    const changes = diffProject(base, local, local.settings)
    const plan = buildConflictPlan(local, remote, changes, local.settings)
    const item = plan.items.find((entry) => entry.entityId !== undefined)
    expect(item?.bothChanged).toBe(true)
    expect(countUnresolved(plan, {})).toBe(1)
    expect(() => applyConflictChoices(remote, local, plan, {})).toThrow(/没有选择/)

    const keepLocal = {
      [choiceKey(item!.id, item!.fields[0]!.path)]: 'local' as const
    }
    const resolved = applyConflictChoices(remote, local, plan, keepLocal)
    expect(resolved.project.entities.characters).toHaveLength(1)
    expect(resolved.project.entities.characters[0]!.summary).toBe('本地新摘要')

    const keepRemote = {
      [choiceKey(item!.id, item!.fields[0]!.path)]: 'remote' as const
    }
    const resolvedRemote = applyConflictChoices(remote, local, plan, keepRemote)
    expect(resolvedRemote.project.entities.characters).toHaveLength(0)
  })

  it('工程设置按顶层键三方合并', () => {
    const { base } = setup()
    const local = edit(base, (project) => {
      project.settings.categories = [
        ...project.settings.categories,
        { id: 'cat_new', name: '新分类', color: '#888888', order: 99 }
      ]
    })
    const remote = edit(base, (project) => {
      project.settings.theme = 'dark'
      project.revision = 3
    })
    const changes = diffProject(base, local, local.settings)
    const plan = buildConflictPlan(local, remote, changes, local.settings)
    const settingsItem = plan.items.find((item) => item.kind === 'settings')
    expect(settingsItem).toBeTruthy()
    expect(plan.conflictCount).toBe(0)

    const resolved = applyConflictChoices(remote, local, plan, {})
    expect(resolved.project.settings.theme).toBe('dark')
    expect(resolved.project.settings.categories.some((item) => item.id === 'cat_new')).toBe(true)
    expect(resolved.settings?.theme).toBeUndefined()
    expect(resolved.settings?.categories).toBeTruthy()
  })
})

describe('文章级冲突三方对比（复用 conflictMerge 纯函数）', () => {
  const base = { title: '原标题', summary: '原摘要', contentText: '原文' }

  it('仅本地改与仅远端改的字段自动采用改动侧，计数正确', () => {
    const localFields = { title: '本地标题', summary: '原摘要', contentText: '原文' }
    const remote = { title: '原标题', summary: '远端摘要', contentText: '原文' }
    const plan = buildArticleConflictPlan(base, localFields, remote, { title: '标题', summary: '摘要' })
    expect(plan.localOnlyCount).toBe(1)
    expect(plan.remoteOnlyCount).toBe(1)
    expect(plan.conflictCount).toBe(0)
    expect(plan.fields.map((field) => field.path)).toEqual(['title', 'summary'])
    expect(plan.fields.find((field) => field.path === 'title')?.label).toBe('标题')
    expect(plan.fields.find((field) => field.path === 'summary')?.label).toBe('摘要')
    expect(applyArticleConflictChoices(localFields, plan, {})).toEqual({ title: '本地标题' })
  })

  it('双方都改过的字段必须选择，选择哪侧就写回哪侧', () => {
    const localFields = { title: '本地标题' }
    const remote = { title: '远端标题' }
    const plan = buildArticleConflictPlan(base, localFields, remote, { title: '标题' })
    expect(plan.conflictCount).toBe(1)
    expect(plan.localOnlyCount).toBe(0)
    expect(() => applyArticleConflictChoices(localFields, plan, {})).toThrow(/两侧都被修改/)

    const keepLocal = { [choiceKey(ARTICLE_CONFLICT_ITEM_ID, 'title')]: 'local' as const }
    expect(applyArticleConflictChoices(localFields, plan, keepLocal)).toEqual({ title: '本地标题' })
    const keepRemote = { [choiceKey(ARTICLE_CONFLICT_ITEM_ID, 'title')]: 'remote' as const }
    expect(applyArticleConflictChoices(localFields, plan, keepRemote)).toEqual({})
  })

  it('显式选择优先于默认侧（与项目级 resolveFieldSide 一致）', () => {
    const localFields = { title: '本地标题', contentText: '新正文' }
    const remote = { title: '原标题', contentText: '原文' }
    const plan = buildArticleConflictPlan(base, localFields, remote)
    const remoteChoice = { [choiceKey(ARTICLE_CONFLICT_ITEM_ID, 'title')]: 'remote' as const }
    expect(applyArticleConflictChoices(localFields, plan, remoteChoice)).toEqual({ contentText: '新正文' })
  })

  it('本地与远端值相同时不进入冲突清单', () => {
    const localFields = { title: '同值', summary: '原摘要' }
    const remote = { title: '同值', summary: '原摘要' }
    const plan = buildArticleConflictPlan(base, localFields, remote)
    expect(plan.fields).toHaveLength(0)
    expect(plan.conflictCount).toBe(0)
  })

  it('共享的 displayValue 与 sameJson 行为一致', () => {
    expect(displayValue(undefined)).toBe('')
    expect(displayValue(null)).toBe('')
    expect(displayValue('文本')).toBe('文本')
    expect(displayValue(12)).toBe('12')
    expect(displayValue(['a', 'b'])).toBe('a、b')
    expect(displayValue([{ name: '甲' }, { label: '乙' }, { title: '丙' }])).toBe('甲、乙、丙')
    const truncated = buildArticleConflictPlan(
      { title: '' },
      { title: '长'.repeat(300) },
      { title: '短' }
    )
    expect(truncated.fields[0]?.local?.length).toBe(201)
    expect(sameJson(null, undefined)).toBe(true)
    expect(sameJson({ a: 1 }, { a: 1 })).toBe(true)
    expect(sameJson({ a: 1 }, { a: 2 })).toBe(false)
  })
})
