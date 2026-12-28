import { useMemo, useState } from 'react'
import type { ContentNodeSummary } from '@oceditor/core'
import { useContentStore } from '../app/contentStore'
import { useAppStore } from '../app/store'
import { useVirtualRows } from '../lib/virtualRows'
import { confirmDialog, promptDialog } from '../app/dialogStore'
import { Button, Icon, Modal, cn } from './ui'

interface VisibleRow {
  node: ContentNodeSummary
  depth: number
  hasChildren: boolean
}

function nodeIcon(node: ContentNodeSummary): string {
  if (node.nodeType === 'folder') return 'book'
  if (node.targetKind === 'worldEntry') return 'book'
  if (node.targetKind === 'currency') return 'grid'
  if (node.targetKind === 'chart') return 'radar'
  return 'pen'
}

function nodeMeta(node: ContentNodeSummary): string {
  if (node.nodeType === 'folder') return `${node.childCount} 项`
  if (node.targetKind === 'currency') {
    const code = node.currency?.code ?? node.currency?.symbol ?? ''
    return code ? `${code}${node.wordCount ? ` · ${node.wordCount} 字` : ''}` : `${node.wordCount ?? 0} 字`
  }
  const updated = node.updatedAt ? new Date(node.updatedAt).toLocaleDateString('zh-CN') : ''
  return `${node.wordCount ?? 0} 字${updated ? ` · ${updated}` : ''}`
}

const ROW_HEIGHT = 32
const VIEWPORT_HEIGHT = 480

export function ArticleTreePane({ workId, viewId }: { workId: string; viewId?: string }) {
  const shell = useContentStore((state) => state.shell)
  const pages = useContentStore((state) => state.pages)
  const viewResults = useContentStore((state) => state.viewResults)
  const expanded = useContentStore((state) => state.expanded)
  const activeNodeId = useContentStore((state) => state.activeNodeId)
  const activeViewByWork = useContentStore((state) => state.activeViewByWork)
  const toggleExpanded = useContentStore((state) => state.toggleExpanded)
  const openArticle = useContentStore((state) => state.openArticle)
  const loadChildren = useContentStore((state) => state.loadChildren)
  const createFolder = useContentStore((state) => state.createFolder)
  const renameNode = useContentStore((state) => state.renameNode)
  const deleteNode = useContentStore((state) => state.deleteNode)
  const moveNode = useContentStore((state) => state.moveNode)
  const projectAccess = useAppStore((state) => state.projectAccess)
  const work = shell?.works.find((item) => item.id === workId)
  const resolvedViewId = viewId ?? activeViewByWork[workId] ?? work?.defaultViewId ?? 'vw_tree'
  const view = work?.views.find((item) => item.id === resolvedViewId) ?? work?.views[0]
  const isTree = (view?.mode ?? 'tree') === 'tree'
  const listResult = viewResults[`${workId}|${view?.id ?? 'vw_tree'}`]

  const [selected, setSelected] = useState<ContentNodeSummary | null>(null)
  const [moveOpen, setMoveOpen] = useState(false)
  const [moveTarget, setMoveTarget] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)

  const rows = useMemo<VisibleRow[]>(() => {
    if (!isTree) {
      const items = listResult?.items ?? []
      return items.map((node) => ({ node, depth: 0, hasChildren: false }))
    }
    const rootPage = pages[`${workId}|`]
    const result: VisibleRow[] = []
    const seen = new Set<string>()
    const walk = (items: ContentNodeSummary[], depth: number) => {
      for (const node of items) {
        if (seen.has(node.nodeId)) continue
        seen.add(node.nodeId)
        const hasChildren = node.childCount > 0
        result.push({ node, depth, hasChildren })
        if (hasChildren && expanded[node.nodeId]) {
          const childPage = pages[`${workId}|${node.nodeId}`]
          if (childPage) walk(childPage.items, depth + 1)
        }
      }
    }
    walk(rootPage?.items ?? [], 0)
    return result
  }, [isTree, listResult, pages, workId, expanded])

  const { onScroll, range } = useVirtualRows(rows.length, ROW_HEIGHT, VIEWPORT_HEIGHT)
  const visibleRows = rows.slice(range.start, range.end)
  const allFolderOptions = useMemo(() => {
    if (!isTree) return []
    const found: ContentNodeSummary[] = []
    for (const page of Object.values(pages)) {
      if (!page) continue
      for (const item of page.items) {
        if (item.nodeType === 'folder') found.push(item)
      }
    }
    if (selected && selected.nodeType === 'folder' && !found.some((item) => item.nodeId === selected.nodeId)) {
      found.push(selected)
    }
    return found
  }, [pages, isTree, selected])

  if (!work) return null
  const readOnly = projectAccess === 'read'

  const handleDropTo = async (targetParentId: string | null) => {
    if (!dragId || readOnly) return
    if (dragId === targetParentId) return
    setBusy(true)
    try {
      await moveNode(dragId, workId, targetParentId)
      if (targetParentId) await loadChildren(workId, targetParentId, { force: true })
    } finally {
      setBusy(false)
      setDragId(null)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b border-line pb-2">
        <Button
          size="sm"
          variant="ghost"
          disabled={readOnly || busy}
          onClick={() => {
            void (async () => {
              const title = await promptDialog('目录名称', { defaultValue: '新目录' })
              if (title !== null) await createFolder(workId, selected?.nodeType === 'folder' ? selected.nodeId : null, title || '新目录')
            })()
          }}
        >
          <Icon name="plus" size={14} /> 目录
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={readOnly || !selected || busy}
          onClick={() => {
            if (!selected) return
            void (async () => {
              const title = await promptDialog('重命名', { defaultValue: selected.title })
              if (title && title !== selected.title) {
                if (selected.nodeType === 'folder') await renameNode(selected, title)
                else if (selected.targetKind && selected.targetId) {
                  await openArticle(selected.targetKind, selected.targetId, selected.nodeId)
                  useContentStore.getState().updateArticle({ title })
                }
              }
            })()
          }}
        >
          <Icon name="edit" size={14} /> 重命名
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={readOnly || !selected || busy}
          onClick={() => {
            setMoveTarget(selected?.parentId ?? '')
            setMoveOpen(true)
          }}
        >
          移动到…
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={readOnly || !selected || busy}
          onClick={() => {
            if (!selected) return
            void (async () => {
              if (await confirmDialog(`删除「${selected.title}」及其子项？`, { danger: true })) {
                await deleteNode(selected)
              }
            })()
          }}
        >
          <Icon name="trash" size={14} /> 删除
        </Button>
      </div>

      {!isTree ? (
        <div className="border-b border-line py-1 text-[11px] text-muted">{listResult?.loading ? '加载中…' : `列表视图 · ${rows.length} 项`}</div>
      ) : null}

      <div
        className="min-h-0 flex-1 overflow-auto"
        style={{ maxHeight: VIEWPORT_HEIGHT }}
        onScroll={onScroll}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          if (event.target === event.currentTarget) void handleDropTo(null)
        }}
      >
        {rows.length === 0 ? (
          <p className="p-4 text-xs text-muted">{pages[`${workId}|`]?.loading ? '加载中…' : '暂无内容，使用上方“新建”按钮开始创作。'}</p>
        ) : (
          <div style={{ height: range.totalHeight, position: 'relative' }} data-virtual-count={visibleRows.length}>
            <div style={{ transform: `translateY(${range.offsetY}px)` }}>
              {visibleRows.map(({ node, depth, hasChildren }) => {
                const active = activeNodeId === node.nodeId
                return (
                  <div
                    key={node.nodeId}
                    draggable={!readOnly}
                    onDragStart={(event) => {
                      setDragId(node.nodeId)
                      event.dataTransfer?.setData('text/plain', node.nodeId)
                    }}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault()
                      event.stopPropagation()
                      void handleDropTo(node.nodeType === 'folder' ? node.nodeId : node.parentId ?? null)
                    }}
                    onClick={() => {
                      setSelected(node)
                      useContentStore.setState({ activeNodeId: node.nodeId })
                      if (node.nodeType === 'folder') {
                        toggleExpanded(node.nodeId, workId)
                      } else if (node.targetKind && node.targetId) {
                        void openArticle(node.targetKind, node.targetId, node.nodeId)
                      }
                    }}
                    className={cn(
                      'flex h-8 cursor-pointer items-center gap-1.5 rounded px-2 text-xs transition hover:bg-raised',
                      active && 'bg-accent-soft text-accent'
                    )}
                    style={{ paddingLeft: 8 + depth * 14 }}
                    title={`${node.title} · ${nodeMeta(node)}`}
                  >
                    {hasChildren ? (
                      <button
                        type="button"
                        aria-label={expanded[node.nodeId] ? '折叠' : '展开'}
                        onClick={(event) => {
                          event.stopPropagation()
                          toggleExpanded(node.nodeId, workId)
                        }}
                        className="flex h-4 w-4 items-center justify-center text-muted"
                      >
                        <Icon name={expanded[node.nodeId] ? 'chevronLeft' : 'chevronRight'} size={12} />
                      </button>
                    ) : (
                      <span className="inline-block h-4 w-4" />
                    )}
                    <Icon name={nodeIcon(node)} size={14} />
                    <span className="min-w-0 flex-1 truncate">{node.title}</span>
                    <span className="shrink-0 text-[10px] text-muted">{nodeMeta(node)}</span>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>

      <Modal
        open={moveOpen}
        onOpenChange={setMoveOpen}
        title="移动到…"
        description="选择目标目录（键盘可操作），将节点移动到目标目录末尾。"
        footer={
          <>
            <Button variant="ghost" onClick={() => setMoveOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={!selected || busy}
              onClick={() => {
                if (!selected) return
                setBusy(true)
                void moveNode(selected.nodeId, workId, moveTarget || null)
                  .then(() => {
                    setMoveOpen(false)
                    setSelected(null)
                  })
                  .finally(() => setBusy(false))
              }}
            >
              移动
            </Button>
          </>
        }
      >
        <label className="block space-y-1 text-xs">
          <span className="label">目标目录</span>
          <select
            className="input"
            value={moveTarget}
            onChange={(event) => setMoveTarget(event.target.value)}
          >
            <option value="">根目录</option>
            {allFolderOptions
              .filter((item) => item.nodeId !== selected?.nodeId)
              .map((item) => (
                <option key={item.nodeId} value={item.nodeId}>
                  {item.title}
                </option>
              ))}
          </select>
        </label>
      </Modal>
    </div>
  )
}

