import { describe, expect, it } from 'vitest'
import { computeVisibleRange } from './virtualRows'

describe('虚拟滚动行计算', () => {
  it('窗口内只渲染可视区 + overscan 的常量级行数', () => {
    const range = computeVisibleRange(3200, 512, 32, 10000, 4)
    expect(range.start).toBe(96)
    expect(range.end - range.start).toBeLessThanOrEqual(30)
    expect(range.totalHeight).toBe(320000)
    expect(range.offsetY).toBe(96 * 32)
  })

  it('空列表与顶部边界安全', () => {
    expect(computeVisibleRange(0, 300, 32, 0)).toEqual({ start: 0, end: 0, offsetY: 0, totalHeight: 0 })
    const top = computeVisibleRange(-100, 300, 32, 50, 2)
    expect(top.start).toBe(0)
    expect(top.end).toBeLessThanOrEqual(50)
  })

  it('末尾不越界', () => {
    const range = computeVisibleRange(999999, 300, 32, 40, 4)
    expect(range.end).toBeLessThanOrEqual(40)
    expect(range.start).toBeLessThan(40)
  })
})
