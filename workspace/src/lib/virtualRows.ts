import { useCallback, useMemo, useState } from 'react'

export interface VirtualRange {
  start: number
  end: number
  offsetY: number
  totalHeight: number
}

/** 固定行高虚拟滚动纯计算：返回需要渲染的行区间与偏移，DOM 行数保持常量级。 */
export function computeVisibleRange(
  scrollTop: number,
  viewportHeight: number,
  rowHeight: number,
  count: number,
  overscan = 6
): VirtualRange {
  if (count <= 0 || rowHeight <= 0) {
    return { start: 0, end: 0, offsetY: 0, totalHeight: 0 }
  }
  const safeTop = Math.max(0, scrollTop)
  const first = Math.min(count - 1, Math.floor(safeTop / rowHeight))
  const visible = Math.ceil(viewportHeight / rowHeight) + 1
  const start = Math.max(0, first - overscan)
  const end = Math.min(count, first + visible + overscan)
  return {
    start,
    end,
    offsetY: start * rowHeight,
    totalHeight: count * rowHeight
  }
}

export function useVirtualRows(
  count: number,
  rowHeight = 32,
  viewportHeight = 480,
  overscan = 6
): { onScroll: (event: { currentTarget: { scrollTop: number } }) => void; scrollTop: number; range: VirtualRange } {
  const [scrollTop, setScrollTop] = useState(0)
  const onScroll = useCallback((event: { currentTarget: { scrollTop: number } }) => {
    setScrollTop(event.currentTarget.scrollTop)
  }, [])
  const range = useMemo(
    () => computeVisibleRange(scrollTop, viewportHeight, rowHeight, count, overscan),
    [scrollTop, viewportHeight, rowHeight, count, overscan]
  )
  return { onScroll, scrollTop, range }
}
