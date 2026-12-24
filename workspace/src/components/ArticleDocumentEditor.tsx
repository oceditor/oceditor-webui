import type { DocumentDoc } from '@oceditor/core'
import { useContentStore, type ActiveArticleState } from '../app/contentStore'
import { RichTextEditor } from './RichTextEditor'
import { Field, Input, Select, Textarea } from './ui'
import { ChartBindingPanel } from './ChartBindingPanel'

export function ArticleDocumentEditor({ article }: { article: ActiveArticleState }) {
  const updateArticle = useContentStore((state) => state.updateArticle)
  const doc = { ...(article.entity as DocumentDoc), ...article.dirtyFields } as DocumentDoc
  const readOnly = useContentStore((state) => state.activeArticle?.saveState === 'error')

  return (
    <div className="space-y-4">
      <Field label="标题">
        <Input
          value={doc.title}
          onChange={(event) => updateArticle({ title: event.target.value })}
          placeholder="章节标题"
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="状态">
          <Select value={doc.status} onChange={(event) => updateArticle({ status: event.target.value })}>
            <option value="idea">构思</option>
            <option value="draft">草稿</option>
            <option value="revised">修订</option>
            <option value="final">定稿</option>
          </Select>
        </Field>
        <Field label="标签（逗号分隔）">
          <Input
            value={(doc.tags ?? []).join(', ')}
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
        <Field label="字数">
          <Input value={String(doc.wordCount ?? 0)} readOnly />
        </Field>
      </div>
      <Field label="摘要">
        <Textarea rows={2} value={doc.summary} onChange={(event) => updateArticle({ summary: event.target.value })} />
      </Field>
      <div>
        <span className="label mb-1 block">正文</span>
        <RichTextEditor
          value={doc.content}
          editable={!readOnly}
          minHeight={360}
          placeholder="开始书写正文…"
          onChange={(content, text) => updateArticle({ content, contentText: text })}
        />
      </div>
      <ChartBindingPanel target={{ kind: 'document', id: article.id }} />
    </div>
  )
}
