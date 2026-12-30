import { blocksToHtml, type EntityStatus, type FieldDef, type FieldValue, type Project, type WorldEntry } from '@oceditor/core'
import { buildWatermarkTileDataUrl } from '../lib/exportImage'
import type { WatermarkStyle } from '../lib/exportPolicy'

const STATUS_LABEL: Record<EntityStatus, string> = {
  concept: '概念',
  draft: '草稿',
  active: '已完成',
  archived: '已归档'
}

const FONT_FAMILY =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif"

const CARD_CSS = `
.oe-export p { margin: 0 0 0.75em; }
.oe-export p.empty { display: none; }
.oe-export h1, .oe-export h2, .oe-export h3, .oe-export h4, .oe-export h5, .oe-export h6 {
  margin: 1em 0 0.5em; line-height: 1.35; font-weight: 600; color: #1f2328;
}
.oe-export h1 { font-size: 1.6em; }
.oe-export h2 { font-size: 1.35em; }
.oe-export h3 { font-size: 1.18em; }
.oe-export h4 { font-size: 1.06em; }
.oe-export ul, .oe-export ol { margin: 0 0 0.75em; padding-left: 1.4em; }
.oe-export li { margin: 0.15em 0; }
.oe-export blockquote {
  margin: 0 0 0.75em; padding-left: 0.9em; border-left: 3px solid #d1d5db; color: #4b5563;
}
.oe-export pre {
  margin: 0 0 0.75em; padding: 0.8em; border-radius: 6px; background: #f6f8fa;
  white-space: pre-wrap; word-break: break-word; font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 0.85em; line-height: 1.5;
}
.oe-export code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 0.9em; }
.oe-export hr { border: 0; border-top: 1px solid #e5e7eb; margin: 1em 0; }
.oe-export img { display: block; max-width: 100%; height: auto; border-radius: 6px; margin: 0.5em 0; }
.oe-export a { color: #2563eb; text-decoration: none; }
.oe-export .missing-image { color: #9ca3af; font-size: 0.85em; }
`

export interface EntityImageCardInclude {
  summary: boolean
  fields: boolean
  body: boolean
  tags: boolean
}

export interface EntityImageCardWatermark {
  style: WatermarkStyle
  /** 已完成占位符替换的最终水印文本 */
  text: string
  opacity: number
}

export interface EntityImageCardProps {
  project: Project
  entry: WorldEntry
  width: number
  include: EntityImageCardInclude
  assetUrls: Record<string, string>
  watermark: EntityImageCardWatermark
}

function fieldValueText(def: FieldDef, value: FieldValue): string {
  if (value === null || value === undefined) return ''
  if (Array.isArray(value)) return value.join('、')
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (def.type === 'rating') return `${value} / 5`
  return String(value).trim()
}

function WatermarkLayer({
  watermark,
  width,
  padding
}: {
  watermark: EntityImageCardWatermark
  width: number
  padding: number
}) {
  if (watermark.style === 'off' || !watermark.text.trim()) return null
  if (watermark.style === 'corner') {
    return (
      <div
        style={{
          position: 'absolute',
          right: padding,
          bottom: Math.round(padding * 0.55),
          zIndex: 50,
          pointerEvents: 'none',
          fontSize: Math.max(12, Math.round(width * 0.014)),
          lineHeight: 1.4,
          color: `rgba(31, 35, 40, ${watermark.opacity})`,
          letterSpacing: '0.04em',
          whiteSpace: 'nowrap'
        }}
      >
        {watermark.text}
      </div>
    )
  }
  const isFull = watermark.style === 'full'
  const fontSize = isFull ? Math.max(14, Math.round(width * 0.02)) : Math.max(16, Math.round(width * 0.022))
  const tileWidth = isFull ? Math.round(fontSize * 12) : Math.round(width * 0.42)
  const tileHeight = isFull ? Math.round(fontSize * 7) : Math.round(width * 0.28)
  const dataUrl = buildWatermarkTileDataUrl({
    text: watermark.text,
    angle: isFull ? -30 : -20,
    fontSize,
    tileWidth,
    tileHeight,
    opacity: watermark.opacity
  })
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 50,
        pointerEvents: 'none',
        backgroundImage: `url("${dataUrl}")`,
        backgroundRepeat: 'repeat',
        backgroundPosition: '0 0'
      }}
    />
  )
}

/** 纯展示的条目导出卡片：固定浅色纸张风格，不跟主题，保证导出结果稳定。 */
export function EntityImageCard({ project, entry, width, include, assetUrls, watermark }: EntityImageCardProps) {
  const padding = Math.round(width * 0.045)
  const scale = width / 1080
  const category = project.settings.categories.find((item) => item.id === entry.categoryId)
  const fieldDefs = project.settings.fieldDefs
    .filter((def) => def.scope === 'worldEntry')
    .sort((a, b) => a.order - b.order)
  const fieldRows = include.fields
    ? fieldDefs
        .map((def) => ({ def, text: fieldValueText(def, entry.fields[def.id]?.value ?? null) }))
        .filter((row) => row.text.length > 0)
    : []
  const bodyHtml = include.body ? blocksToHtml(entry.body, { resolveAsset: (id) => assetUrls[id] }) : ''
  const hasBody = include.body && (entry.bodyText.trim().length > 0 || bodyHtml.includes('<img'))
  const tags = include.tags ? entry.tags.filter((tag) => tag.trim().length > 0) : []
  const refNames = entry.linkedEntityRefs
    .map((ref) =>
      ref.kind === 'character'
        ? project.entities.characters.find((item) => item.id === ref.id)?.name
        : ref.kind === 'worldEntry'
          ? project.entities.worldEntries.find((item) => item.id === ref.id)?.title
          : undefined
    )
    .filter((name): name is string => Boolean(name))
  const aliases = entry.aliases.filter((alias) => alias.trim().length > 0)

  const sectionGap = Math.round(28 * scale)
  const smallFont = Math.max(12, Math.round(width * 0.0135))

  return (
    <div
      className="oe-export"
      style={{
        position: 'relative',
        width,
        boxSizing: 'border-box',
        padding,
        backgroundColor: '#ffffff',
        color: '#333333',
        fontFamily: FONT_FAMILY,
        fontSize: Math.max(14, Math.round(width * 0.0175)),
        lineHeight: 1.7,
        textAlign: 'left',
        overflow: 'hidden'
      }}
    >
      <style>{CARD_CSS}</style>

      <header style={{ marginBottom: sectionGap }}>
        <h1 style={{ margin: 0, fontSize: Math.round(width * 0.044), lineHeight: 1.3, color: '#1f2328' }}>
          {entry.title}
        </h1>
        <div
          style={{
            marginTop: Math.round(10 * scale),
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: Math.round(10 * scale),
            fontSize: smallFont,
            color: '#6b7280'
          }}
        >
          <span
            style={{
              padding: `${Math.round(2 * scale)}px ${Math.round(10 * scale)}px`,
              borderRadius: 999,
              border: '1px solid #d1d5db',
              color: '#4b5563'
            }}
          >
            {STATUS_LABEL[entry.status]}
          </span>
          {category ? (
            <span
              style={{
                padding: `${Math.round(2 * scale)}px ${Math.round(10 * scale)}px`,
                borderRadius: 999,
                backgroundColor: '#f3f4f6',
                color: '#4b5563'
              }}
            >
              {category.name}
            </span>
          ) : null}
          {aliases.length > 0 ? <span>别名：{aliases.join('、')}</span> : null}
        </div>
      </header>

      {include.summary && entry.summary.trim() ? (
        <section style={{ marginBottom: sectionGap }}>
          <div
            style={{
              padding: `${Math.round(14 * scale)}px ${Math.round(18 * scale)}px`,
              borderLeft: '4px solid #d1d5db',
              backgroundColor: '#f9fafb',
              color: '#4b5563',
              whiteSpace: 'pre-wrap',
              lineHeight: 1.75
            }}
          >
            {entry.summary}
          </div>
        </section>
      ) : null}

      {fieldRows.length > 0 ? (
        <section style={{ marginBottom: sectionGap }}>
          <h2
            style={{
              margin: `0 0 ${Math.round(12 * scale)}px`,
              paddingBottom: Math.round(6 * scale),
              borderBottom: '1px solid #e5e7eb',
              fontSize: Math.round(width * 0.024),
              color: '#1f2328'
            }}
          >
            自定义字段
          </h2>
          <dl style={{ margin: 0, display: 'grid', rowGap: Math.round(8 * scale) }}>
            {fieldRows.map(({ def, text }) => (
              <div
                key={def.id}
                style={{ display: 'grid', gridTemplateColumns: 'minmax(120px, 26%) 1fr', gap: Math.round(16 * scale) }}
              >
                <dt style={{ color: '#6b7280', fontSize: smallFont * 1.1 }}>{def.label}</dt>
                <dd style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{text}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {hasBody ? (
        <section style={{ marginBottom: sectionGap }}>
          <h2
            style={{
              margin: `0 0 ${Math.round(12 * scale)}px`,
              paddingBottom: Math.round(6 * scale),
              borderBottom: '1px solid #e5e7eb',
              fontSize: Math.round(width * 0.024),
              color: '#1f2328'
            }}
          >
            条目正文
          </h2>
          <div dangerouslySetInnerHTML={{ __html: bodyHtml }} />
        </section>
      ) : null}

      {tags.length > 0 ? (
        <section style={{ marginBottom: sectionGap }}>
          <h2
            style={{
              margin: `0 0 ${Math.round(12 * scale)}px`,
              paddingBottom: Math.round(6 * scale),
              borderBottom: '1px solid #e5e7eb',
              fontSize: Math.round(width * 0.024),
              color: '#1f2328'
            }}
          >
            标签
          </h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: Math.round(8 * scale) }}>
            {tags.map((tag) => (
              <span
                key={tag}
                style={{
                  padding: `${Math.round(2 * scale)}px ${Math.round(10 * scale)}px`,
                  borderRadius: 999,
                  backgroundColor: '#f3f4f6',
                  color: '#4b5563',
                  fontSize: smallFont * 1.05
                }}
              >
                {tag}
              </span>
            ))}
          </div>
        </section>
      ) : null}

      {refNames.length > 0 ? (
        <section>
          <h2
            style={{
              margin: `0 0 ${Math.round(12 * scale)}px`,
              paddingBottom: Math.round(6 * scale),
              borderBottom: '1px solid #e5e7eb',
              fontSize: Math.round(width * 0.024),
              color: '#1f2328'
            }}
          >
            关联实体
          </h2>
          <p style={{ margin: 0, color: '#4b5563' }}>{refNames.join('、')}</p>
        </section>
      ) : null}

      <WatermarkLayer watermark={watermark} width={width} padding={padding} />
    </div>
  )
}
