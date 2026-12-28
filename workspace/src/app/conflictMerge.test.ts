import { describe, expect, it } from 'vitest'
import { createCharacter, createProject, diffProject, type Project } from '@oceditor/core'
import { applyConflictChoices, buildConflictPlan, choiceKey, countUnresolved } from './conflictMerge'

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
