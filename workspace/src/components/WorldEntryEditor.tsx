import type { WorldEntry } from '@oceditor/core'
import { useContentStore, type ActiveArticleState } from '../app/contentStore'
import { RichTextEditor } from './RichTextEditor'
import { Field, Input, Select, Textarea } from './ui'
import { ChartBindingPanel } from './ChartBindingPanel'

export function WorldEntryEditor({ article }: { article: ActiveArticleState }) {
  const updateArticle = useContentStore((state) => state.updateArticle)
  const shell = useContentStore((state) => state.shell)
  const entry = { ...(article.entity as WorldEntry), ...article.dirtyFields } as WorldEntry
  const categories = shell?.settings.categories ?? []
  const readOnly = article.saveState === 'error'

  return (
    <div className="space-y-4">
      <Field label="条目标题">
        <Input value={entry.title} onChange={(event) => updateArticle({ title: event.target.value })} placeholder="概念/物品/地点名称" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="分类">
          <Select value={entry.categoryId} onChange={(event) => updateArticle({ categoryId: event.target.value })}>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="状态">
          <Select value={entry.status} onChange={(event) => updateArticle({ status: event.target.value })}>
            <option value="concept">概念</option>
            <option value="draft">草稿</option>
            <option value="active">启用</option>
            <option value="archived">归档</option>
          </Select>
        </Field>
        <Field label="别名（逗号分隔）">
          <Input
            value={(entry.aliases ?? []).join(', ')}
            onChange={(event) =>
              updateArticle({
                aliases: event.target.value
                  .split(',')
                  .map((item) => item.trim())
                  .filter(Boolean)
              })
            }
          />
        </Field>
        <Field label="标签（逗号分隔）">
          <Input
            value={(entry.tags ?? []).join(', ')}
            onChange={(event) =>
              updateArticle({
                tags: event.target.value
                  .split(',')
                  .map((item) => item.trim())
                  .filter(Boolean)
              })
            }
          />
        </Field>
      </div>
      <Field label="摘要">
        <Textarea rows={2} value={entry.summary} onChange={(event) => updateArticle({ summary: event.target.value })} />
      </Field>
      <div>
        <span className="label mb-1 block">条目正文</span>
        <RichTextEditor
          value={entry.body}
          editable={!readOnly}
          minHeight={300}
          placeholder="书写概念条目正文，可使用 [[双链]] / @角色…"
          onChange={(body, bodyText) => updateArticle({ body, bodyText })}
        />
      </div>
      <ChartBindingPanel target={{ kind: 'worldEntry', id: article.id }} />
    </div>
  )
}
