import { useEffect, useMemo, useState } from 'react'
import {
  REAL_CURRENCY_CODES,
  convertCurrency,
  currencyMatrix,
  findCurrencyRateConflicts,
  formatRate,
  validateAnchorInput,
  type Currency,
  type CurrencyAnchor,
  type CurrencyRate
} from '@oceditor/core'
import { useContentStore } from '../app/contentStore'
import { Button, Field, Input, Select, Textarea } from './ui'
import { TextListInput } from './FieldControl'
import { ChartBindingPanel } from './ChartBindingPanel'

/** 锚定物常用单位（仅作输入建议，仍可自由填写）。 */
const ANCHOR_UNITS = ['克', '千克', '两', '斤', '吨', '盎司', '磅', '个', '件', '枚', '只', '箱', '升', '毫升', '米']

function anchorId(): string {
  return `anc_${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`
}

function rateId(): string {
  return `rate_${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`
}

export function CurrencyEditor({
  currency,
  currencies,
  onChange
}: {
  currency: Currency
  currencies: Currency[]
  onChange: (patch: Record<string, unknown>) => void
}) {
  const loadCurrencies = useContentStore((state) => state.loadCurrencies)
  const [amount, setAmount] = useState('1')
  const [targetType, setTargetType] = useState<'currency' | 'real'>('currency')
  const [targetId, setTargetId] = useState('')
  const [realCode, setRealCode] = useState('CNY')
  const [customTarget, setCustomTarget] = useState('')

  useEffect(() => {
    void loadCurrencies()
  }, [loadCurrencies])

  const others = useMemo(() => currencies.filter((item) => item.id !== currency.id), [currencies, currency.id])
  const mergedList = useMemo(() => {
    const exists = currencies.some((item) => item.id === currency.id)
    return exists ? currencies.map((item) => (item.id === currency.id ? currency : item)) : [...currencies, currency]
  }, [currencies, currency])
  const conflicts = useMemo(() => findCurrencyRateConflicts(mergedList), [mergedList])

  const converterResult = useMemo(() => {
    const parsed = Number(amount)
    if (!Number.isFinite(parsed) || parsed < 0) return null
    try {
      if (targetType === 'currency') {
        if (!targetId) return null
        return convertCurrency(mergedList, parsed, currency.id, { type: 'currency', id: targetId })
      }
      if (!realCode.trim()) return null
      return convertCurrency(mergedList, parsed, currency.id, { type: 'real', code: realCode.trim() })
    } catch {
      return null
    }
  }, [amount, targetType, targetId, realCode, currency.id, mergedList])

  const matrix = useMemo(
    () => currencyMatrix(mergedList).filter((cell) => cell.from === currency.id),
    [mergedList, currency.id]
  )

  const updateAnchor = (id: string, patch: Partial<CurrencyAnchor>) => {
    const next = currency.anchors.map((anchor) =>
      anchor.id === id ? ({ ...anchor, ...patch } as CurrencyAnchor) : anchor
    )
    onChange({ anchors: next })
  }

  const addAnchor = () => {
    const anchor: CurrencyAnchor = {
      id: anchorId(),
      type: 'currency',
      targetCurrencyId: others[0]?.id ?? '',
      rate: 1,
      ...(currency.anchors.length === 0 ? { primary: true } : {})
    }
    onChange({ anchors: [...currency.anchors, anchor] })
  }

  const removeAnchor = (id: string) => onChange({ anchors: currency.anchors.filter((anchor) => anchor.id !== id) })

  const setPrimary = (id: string) => {
    onChange({
      anchors: currency.anchors.map((anchor) => ({
        ...anchor,
        ...(anchor.id === id ? { primary: true } : anchor.primary ? { primary: false } : {})
      }))
    })
  }

  const addCustomRate = () => {
    if (!customTarget) return
    const rate: CurrencyRate = {
      id: rateId(),
      targetCurrencyId: customTarget,
      rate: 1
    }
    onChange({ customRates: [...currency.customRates, rate] })
    setCustomTarget('')
  }

  const updateCustomRate = (id: string, patch: Partial<CurrencyRate>) => {
    onChange({
      customRates: currency.customRates.map((rate) => (rate.id === id ? { ...rate, ...patch } : rate))
    })
  }

  const removeCustomRate = (id: string) => {
    onChange({ customRates: currency.customRates.filter((rate) => rate.id !== id) })
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="货币名称">
          <Input value={currency.title} onChange={(event) => onChange({ title: event.target.value })} />
        </Field>
        <Field label="短代码（如 GOLD）">
          <Input value={currency.code ?? ''} onChange={(event) => onChange({ code: event.target.value })} />
        </Field>
        <Field label="符号">
          <Input value={currency.symbol ?? ''} onChange={(event) => onChange({ symbol: event.target.value })} />
        </Field>
        <Field label="状态">
          <Select value={currency.status} onChange={(event) => onChange({ status: event.target.value })}>
            <option value="concept">设定中</option>
            <option value="draft">草稿</option>
            <option value="active">启用</option>
            <option value="archived">归档</option>
          </Select>
        </Field>
      </div>
      <Field label="简介">
        <Textarea rows={2} value={currency.description} onChange={(event) => onChange({ description: event.target.value })} />
      </Field>
      <Field label="标签" hint="用顿号、逗号或空格分隔">
        <TextListInput value={currency.tags ?? []} onChange={(tags) => onChange({ tags })} />
      </Field>

      <section className="space-y-2 rounded-lg border border-line p-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">锚定物（主锚定优先）</h3>
          <Button size="sm" variant="ghost" onClick={addAnchor}>
            + 添加锚定
          </Button>
        </div>
        {currency.anchors.length === 0 ? <p className="text-xs text-muted">尚未配置锚定，可锚定另一条货币或物品/现实货币。</p> : null}
        {currency.anchors.map((anchor) => {
          const errors = validateAnchorInput(anchor, currency.id)
          return (
            <div key={anchor.id} className="space-y-2 rounded border border-line p-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  className="h-8 text-xs"
                  value={anchor.type}
                  onChange={(event) => {
                    const type = event.target.value as 'currency' | 'item'
                    if (type === anchor.type) return
                    updateAnchor(
                      anchor.id,
                      type === 'currency'
                        ? { type: 'currency', targetCurrencyId: others[0]?.id ?? '', rate: 1 }
                        : { type: 'item', name: '', unit: '', quantityPerUnit: 1 }
                    )
                  }}
                >
                  <option value="currency">直接锚定货币</option>
                  <option value="item">锚定物品</option>
                </Select>
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={Boolean(anchor.primary)}
                    onChange={() => setPrimary(anchor.id)}
                  />
                  主锚定
                </label>
                <Button size="sm" variant="ghost" onClick={() => removeAnchor(anchor.id)}>
                  删除
                </Button>
              </div>
              {anchor.type === 'currency' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span>1 {currency.title || '本币'} =</span>
                  <Input
                    type="number"
                    step="any"
                    min={0}
                    className="h-8 w-24 text-xs"
                    value={anchor.rate}
                    onChange={(event) => updateAnchor(anchor.id, { rate: Number(event.target.value) })}
                  />
                  <Select
                    className="h-8 text-xs"
                    value={anchor.targetCurrencyId}
                    onChange={(event) => updateAnchor(anchor.id, { targetCurrencyId: event.target.value })}
                  >
                    <option value="">选择货币</option>
                    {others.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                      </option>
                    ))}
                  </Select>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>1 {currency.title || '本币'} =</span>
                    <Input
                      type="number"
                      step="any"
                      min={0}
                      className="h-8 w-24 text-xs"
                      value={anchor.quantityPerUnit}
                      onChange={(event) => updateAnchor(anchor.id, { quantityPerUnit: Number(event.target.value) })}
                    />
                    <Input
                      className="h-8 w-28 text-xs"
                      placeholder="锚定物名称"
                      value={anchor.name}
                      onChange={(event) => updateAnchor(anchor.id, { name: event.target.value })}
                    />
                    <Input
                      list="anchor-units"
                      className="h-8 w-28 text-xs"
                      placeholder="单位（克/斤/个…）"
                      value={anchor.unit ?? ''}
                      onChange={(event) => updateAnchor(anchor.id, { unit: event.target.value })}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={Boolean(anchor.price)}
                        onChange={(event) =>
                          updateAnchor(anchor.id, {
                            price: event.target.checked
                              ? { amount: 1, currency: { type: 'real', code: 'CNY' } }
                              : undefined
                          })
                        }
                      />
                      填写锚定物价格
                    </label>
                    {anchor.price ? (
                      <>
                        <span>1 单位锚定物 =</span>
                        <Input
                          type="number"
                          step="any"
                          min={0}
                          className="h-8 w-24 text-xs"
                          value={anchor.price.amount}
                          onChange={(event) =>
                            updateAnchor(anchor.id, {
                              price: { ...anchor.price!, amount: Number(event.target.value) }
                            })
                          }
                        />
                        <Select
                          className="h-8 text-xs"
                          value={anchor.price.currency.type}
                          onChange={(event) => {
                            const type = event.target.value as 'world' | 'real'
                            updateAnchor(anchor.id, {
                              price: {
                                ...anchor.price!,
                                currency:
                                  type === 'world'
                                    ? { type: 'world', currencyId: others[0]?.id ?? '' }
                                    : { type: 'real', code: 'CNY' }
                              }
                            })
                          }}
                        >
                          <option value="real">现实货币</option>
                          <option value="world">世界货币</option>
                        </Select>
                        {anchor.price.currency.type === 'real' ? (
                          <Input
                            list="real-currency-codes"
                            className="h-8 w-24 text-xs"
                            value={anchor.price.currency.code}
                            onChange={(event) =>
                              updateAnchor(anchor.id, {
                                price: {
                                  ...anchor.price!,
                                  currency: { type: 'real', code: event.target.value.toUpperCase() }
                                }
                              })
                            }
                          />
                        ) : (
                          <Select
                            className="h-8 text-xs"
                            value={anchor.price.currency.currencyId}
                            onChange={(event) =>
                              updateAnchor(anchor.id, {
                                price: {
                                  ...anchor.price!,
                                  currency: { type: 'world', currencyId: event.target.value }
                                }
                              })
                            }
                          >
                            <option value="">选择货币</option>
                            {others.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.title}
                              </option>
                            ))}
                          </Select>
                        )}
                      </>
                    ) : null}
                  </div>
                </div>
              )}
              {errors.length > 0 ? <p className="text-[11px] text-danger">{errors.join('；')}</p> : null}
            </div>
          )
        })}
        <datalist id="real-currency-codes">
          {REAL_CURRENCY_CODES.map((code) => (
            <option key={code} value={code} />
          ))}
        </datalist>
        <datalist id="anchor-units">
          {ANCHOR_UNITS.map((unit) => (
            <option key={unit} value={unit} />
          ))}
        </datalist>
      </section>

      <section className="space-y-2 rounded-lg border border-line p-3">
        <h3 className="text-sm font-semibold">自定义汇率（优先于锚定推导）</h3>
        {conflicts.length > 0 ? (
          <div className="space-y-1">
            {conflicts.map((conflict) => (
              <p key={`${conflict.a}-${conflict.b}`} className="text-[11px] text-warning">
                ⚠ {conflict.message}
              </p>
            ))}
          </div>
        ) : null}
        {currency.customRates.map((rate) => {
          const target = currencies.find((item) => item.id === rate.targetCurrencyId)
          return (
            <div key={rate.id} className="flex flex-wrap items-center gap-2 text-xs">
              <span>1 {currency.title || '本币'} =</span>
              <Input
                type="number"
                step="any"
                min={0}
                className="h-8 w-24 text-xs"
                value={rate.rate}
                onChange={(event) => updateCustomRate(rate.id, { rate: Number(event.target.value) })}
              />
              <Select
                className="h-8 text-xs"
                value={rate.targetCurrencyId}
                onChange={(event) => updateCustomRate(rate.id, { targetCurrencyId: event.target.value })}
              >
                <option value="">选择货币</option>
                {others.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </Select>
              <span className="text-[11px] text-muted">反向：1 {target?.title ?? '?'} = {formatRate(rate.rate > 0 ? 1 / rate.rate : null)} {currency.title}</span>
              <Button size="sm" variant="ghost" onClick={() => removeCustomRate(rate.id)}>
                删除
              </Button>
            </div>
          )
        })}
        <div className="flex flex-wrap items-center gap-2">
          <Select
            className="h-8 text-xs"
            value={customTarget}
            onChange={(event) => setCustomTarget(event.target.value)}
          >
            <option value="">选择目标货币…</option>
            {others
              .filter((item) => !currency.customRates.some((rate) => rate.targetCurrencyId === item.id))
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
          </Select>
          <Button size="sm" variant="ghost" disabled={!customTarget} onClick={addCustomRate}>
            + 添加自定义汇率
          </Button>
        </div>
      </section>

      <section className="space-y-2 rounded-lg border border-line p-3">
        <h3 className="text-sm font-semibold">汇率换算器</h3>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Input
            type="number"
            step="any"
            min={0}
            className="h-8 w-24 text-xs"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
          <span>{currency.title || '本币'} →</span>
          <Select
            className="h-8 text-xs"
            value={targetType}
            onChange={(event) => setTargetType(event.target.value as 'currency' | 'real')}
          >
            <option value="currency">世界货币</option>
            <option value="real">现实货币</option>
          </Select>
          {targetType === 'currency' ? (
            <Select className="h-8 text-xs" value={targetId} onChange={(event) => setTargetId(event.target.value)}>
              <option value="">选择目标货币</option>
              {others.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </Select>
          ) : (
            <Input
              list="real-currency-codes"
              className="h-8 w-24 text-xs"
              value={realCode}
              onChange={(event) => setRealCode(event.target.value.toUpperCase())}
            />
          )}
        </div>
        {converterResult ? (
          <div className="rounded border border-line bg-bg p-2 text-xs">
            {converterResult.result === null ? (
              <p className="text-muted">{converterResult.warnings.join('；')}</p>
            ) : (
              <>
                <p className="font-medium">
                  {formatRate(converterResult.amount)} {currency.title} = {formatRate(converterResult.result)}{' '}
                  {targetType === 'currency'
                    ? currencies.find((item) => item.id === targetId)?.title ?? ''
                    : realCode}
                </p>
                <p className="text-muted">
                  来源：{converterResult.source === 'custom' ? '自定义汇率' : converterResult.source === 'real' ? '现实物品推导' : '锚定推导'}
                  {converterResult.path.length > 0 ? ` · 路径：${converterResult.path.join(' → ')}` : ''}
                </p>
                <p className="text-muted">{converterResult.formula}</p>
                {converterResult.warnings.map((warning) => (
                  <p key={warning} className="text-warning">
                    ⚠ {warning}
                  </p>
                ))}
              </>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted">选择目标货币并填写数量后实时计算（离线纯前端计算，不发起网络请求）。</p>
        )}
      </section>

      <section className="space-y-2 rounded-lg border border-line p-3">
        <h3 className="text-sm font-semibold">全部货币换算表（从 {currency.title || '本币'} 出发）</h3>
        <div className="overflow-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-muted">
                <th className="py-1 pr-2">目标</th>
                <th className="py-1 pr-2">汇率</th>
                <th className="py-1 pr-2">来源</th>
                <th className="py-1">路径</th>
              </tr>
            </thead>
            <tbody>
              {matrix.map((cell) => (
                <tr key={`${cell.from}-${cell.to}`} className="border-t border-line">
                  <td className="py-1 pr-2">{cell.toTitle}</td>
                  <td className="py-1 pr-2">{formatRate(cell.rate)}</td>
                  <td className="py-1 pr-2">{cell.source === 'custom' ? '自定义' : cell.source ? '锚定推导' : '—'}</td>
                  <td className="py-1 text-muted">{cell.path.join(' → ') || cell.warnings[0] || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <ChartBindingPanel target={{ kind: 'currency', id: currency.id }} />
    </div>
  )
}
