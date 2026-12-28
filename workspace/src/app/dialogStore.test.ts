import { beforeEach, describe, expect, it } from 'vitest'
import { confirmDialog, promptDialog, useDialogStore } from './dialogStore'

describe('全局弹窗队列', () => {
  beforeEach(() => {
    useDialogStore.setState({ queue: [] })
  })

  it('确认框确认返回 true，取消返回 false', async () => {
    const first = confirmDialog('删除这一项？', { danger: true })
    expect(useDialogStore.getState().queue).toHaveLength(1)
    expect(useDialogStore.getState().queue[0]).toMatchObject({ kind: 'confirm', options: { danger: true } })
    useDialogStore.getState().resolveConfirm(true)
    await expect(first).resolves.toBe(true)

    const second = confirmDialog('再来一次？')
    useDialogStore.getState().resolveConfirm(false)
    await expect(second).resolves.toBe(false)
  })

  it('输入框确认返回文本，取消返回 null', async () => {
    const first = promptDialog('分支名称', { defaultValue: 'main' })
    useDialogStore.getState().resolvePrompt('dev')
    await expect(first).resolves.toBe('dev')

    const second = promptDialog('目录名称')
    useDialogStore.getState().resolvePrompt(null)
    await expect(second).resolves.toBeNull()
  })

  it('连续发起的弹窗按顺序逐个处理', async () => {
    const a = confirmDialog('第一个')
    const b = promptDialog('第二个')
    expect(useDialogStore.getState().queue).toHaveLength(2)
    useDialogStore.getState().resolveConfirm(true)
    useDialogStore.getState().resolvePrompt('ok')
    await expect(a).resolves.toBe(true)
    await expect(b).resolves.toBe('ok')
    expect(useDialogStore.getState().queue).toHaveLength(0)
  })
})
