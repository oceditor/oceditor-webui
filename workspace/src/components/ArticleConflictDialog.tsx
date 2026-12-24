import { useContentStore } from '../app/contentStore'
import { Button, Modal } from './ui'

/** 实体级冲突弹窗：绝不静默覆盖，固定给出载入远端 / 另存新条目 / 取消三种选择。 */
export function ArticleConflictDialog() {
  const conflict = useContentStore((state) => state.conflict)
  const loadRemoteForConflict = useContentStore((state) => state.loadRemoteForConflict)
  const saveLocalAsNewArticle = useContentStore((state) => state.saveLocalAsNewArticle)
  const dismissConflict = useContentStore((state) => state.dismissConflict)
  if (!conflict) return null
  return (
    <Modal
      open={Boolean(conflict)}
      onOpenChange={(open) => {
        if (!open) dismissConflict()
      }}
      title="文章版本冲突"
      description={`${conflict.message}。本地修改已保存在本机草稿，请选择处理方式，系统不会覆盖任一侧内容。`}
      footer={
        <>
          <Button variant="ghost" onClick={() => dismissConflict()}>
            取消
          </Button>
          <Button onClick={() => void loadRemoteForConflict(conflict.kind, conflict.id)}>
            载入远端
          </Button>
          <Button variant="primary" onClick={() => void saveLocalAsNewArticle()}>
            以本地另存为新条目
          </Button>
        </>
      }
    >
      <div className="space-y-2 text-xs text-muted">
        <p>
          目标：{conflict.kind} / {conflict.id}（本地基于版本 {conflict.baseRevision}）
        </p>
        {conflict.remoteSummary ? <p>远端：{conflict.remoteSummary.summary}</p> : null}
        <pre className="max-h-48 overflow-auto rounded border border-line bg-bg p-2 text-[11px] text-ink">
          {JSON.stringify(conflict.localFields, null, 2).slice(0, 2000)}
        </pre>
      </div>
    </Modal>
  )
}
