import { useEffect, useState } from 'react'
import { useDialogStore } from '../app/dialogStore'
import { Button, Input, Modal } from './ui'

/** 全局确认 / 输入对话框宿主：渲染 dialogStore 队列里的队首请求。 */
export function DialogHost() {
  const head = useDialogStore((state) => state.queue[0])
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (head?.kind === 'prompt') {
      setValue(head.options.defaultValue ?? '')
      setError(null)
    }
  }, [head?.id, head?.kind])

  if (!head) return null

  if (head.kind === 'confirm') {
    const danger = Boolean(head.options.danger)
    return (
      <Modal
        open
        onOpenChange={(open) => {
          if (!open) useDialogStore.getState().resolveConfirm(false)
        }}
        title={head.options.title ?? (danger ? '请确认操作' : '确认')}
        footer={
          <>
            <Button onClick={() => useDialogStore.getState().resolveConfirm(false)}>
              {head.options.cancelText ?? '取消'}
            </Button>
            <Button
              variant={danger ? 'danger' : 'primary'}
              onClick={() => useDialogStore.getState().resolveConfirm(true)}
            >
              {head.options.confirmText ?? '确定'}
            </Button>
          </>
        }
      >
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink">{head.message}</p>
      </Modal>
    )
  }

  const submit = () => {
    const trimmed = value.trim()
    const validate = head.options.validate
    if (validate) {
      const message = validate(trimmed)
      if (message) {
        setError(message)
        return
      }
    } else if (!trimmed && !head.options.allowEmpty) {
      setError('内容不能为空')
      return
    }
    useDialogStore.getState().resolvePrompt(trimmed)
  }

  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) useDialogStore.getState().resolvePrompt(null)
      }}
      title={head.title}
      description={head.options.description}
      footer={
        <>
          <Button onClick={() => useDialogStore.getState().resolvePrompt(null)}>
            {head.options.cancelText ?? '取消'}
          </Button>
          <Button variant="primary" onClick={submit}>
            {head.options.confirmText ?? '确定'}
          </Button>
        </>
      }
    >
      <Input
        autoFocus
        value={value}
        placeholder={head.options.placeholder}
        onChange={(event) => {
          setValue(event.target.value)
          setError(null)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            submit()
          }
        }}
      />
      {error ? <p className="mt-1.5 text-xs text-danger">{error}</p> : null}
    </Modal>
  )
}
