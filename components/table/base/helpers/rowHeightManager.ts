import { VerticalRenderRange } from '../interfaces'
import { OVERSCAN_SIZE, sum, DISTANCE_TO_BOTTOM_THRESHOLD_IN_VIEWPORTS, DISTANCE_TO_TOP_THRESHOLD_IN_VIEWPORTS } from '../utils'

export function getFullRenderRange(rowCount: number): VerticalRenderRange {
  return {
    topIndex: 0,
    topBlank: 0,
    bottomIndex: rowCount,
    bottomBlank: 0
  }
}

export function makeRowHeightManager(initRowCount: number, estimatedRowHeight: number) {
  const cache = new Array<number>(initRowCount).fill(estimatedRowHeight)
  let lastOffset = 0
  let lastScrollDirection: 'up' | 'down' = 'down'

  function getRenderRange(offset: number, maxRenderHeight: number, rowCount: number, isFromScrollEvent = false) {
    if (cache.length !== rowCount) {
      setRowCount(rowCount)
    }
    // 判断滚动方向：当前 offset > lastOffset 表示向下滚动，< 表示向上滚动
    let scrollDirection: 'up' | 'down' = offset > lastOffset ? 'down' : 'up'
    if (offset === lastOffset) {
      scrollDirection = lastScrollDirection
    }
    // console.log('scrollDirection', scrollDirection, offset, ' ', lastOffset, 'isFromScrollEvent', isFromScrollEvent)
    lastOffset = offset
    lastScrollDirection = scrollDirection

    if (maxRenderHeight <= 0) {
      // maxRenderHeight <= 0 说明表格目前在 viewport 之外
      if (offset <= 0) {
        // 表格在 viewport 下方
        return getRenderRangeWhenBelowView()
      } else {
        // 表格在 viewport 上方
        return getRenderRangeWhenAboveView()
      }
    } else {
      // 表格与 viewport 相交
      return getRenderRangeWhenInView(isFromScrollEvent, maxRenderHeight, rowCount)
    }

    function getRenderRangeWhenBelowView(): VerticalRenderRange {
      const start = { topIndex: 0, topBlank: 0 }
      const end = getEnd(0, start, false, 0, rowCount)
      return { ...start, ...end }
    }

    function getRenderRangeWhenAboveView(): VerticalRenderRange {
      const totalSize = getEstimatedTotalSize(rowCount)
      const start = getStart(totalSize, false, 0, rowCount)
      const end = getEnd(totalSize, start, false, 0, rowCount)
      return { ...start, ...end }
    }

    function getRenderRangeWhenInView(isFromScrollEvent = false, maxRenderHeight: number, rowCount: number): VerticalRenderRange {
      const start = getStart(offset, isFromScrollEvent, maxRenderHeight, rowCount, scrollDirection)
      const end = getEnd(offset + maxRenderHeight, start, isFromScrollEvent, maxRenderHeight, rowCount, scrollDirection)
      return { ...start, ...end }
    }

    /** 获取虚拟滚动在 开始位置上的信息 */
    function getStart(offset: number, isFromScrollEvent = false, maxRenderHeight = 0, rowCount = 0, scrollDirection?: 'up' | 'down') {
      if (cache.length === 0) {
        return { topIndex: 0, topBlank: 0 }
      }
      let topIndex = 0
      let topBlank = 0
      while (topIndex < cache.length) {
        const h = cache[topIndex]
        if (topBlank + h >= offset) {
          break
        }
        topBlank += h
        topIndex += 1
      }
      return overscanUpwards(topIndex, topBlank, isFromScrollEvent, maxRenderHeight, scrollDirection)
    }

    function overscanUpwards(topIndex: number, topBlank: number, isFromScrollEvent = false, maxRenderHeight = 0, scrollDirection?: 'up' | 'down') {
      let bufferSize: number

      if (isFromScrollEvent && scrollDirection) {
        if (scrollDirection === 'up') {
          // 向上滚动时，向上缓冲区需要更大，确保向上滑动时有足够内容
          bufferSize = maxRenderHeight * DISTANCE_TO_TOP_THRESHOLD_IN_VIEWPORTS
        } else {
          // 向下滚动时，向上缓冲区可以减少, 系数-0.2 表示 向上缓冲区 占 总高度 的 20%，可调
          bufferSize = maxRenderHeight * 0.2
        }
      } else {
        // 非滚动事件时，使用默认缓冲区大小 如第一次加载
        bufferSize = OVERSCAN_SIZE * 2
      }
      let overscanSize = 0
      let overscanCount = 0
      while (overscanCount < topIndex && overscanSize < bufferSize) {
        overscanCount += 1
        overscanSize += cache[topIndex - overscanCount]
      }
      return {
        topIndex: topIndex - overscanCount,
        topBlank: topBlank - overscanSize
      }
    }

    /** 获取虚拟滚动 在结束位置上的信息 */
    function getEnd(endOffset: number, startInfo: Pick<VerticalRenderRange, 'topIndex' | 'topBlank'>, isFromScrollEvent = false, maxRenderHeight = 0, rowCount = 0, scrollDirection?: 'up' | 'down') {
      let bottomIndex = startInfo.topIndex
      let offset = startInfo.topBlank
      while (bottomIndex < rowCount && offset < endOffset) {
        offset += cache[bottomIndex]
        bottomIndex += 1
      }
      const bottomBlank = getEstimatedTotalSize(rowCount) - offset
      return overscanDownwards(bottomIndex, bottomBlank, isFromScrollEvent, maxRenderHeight, scrollDirection)
    }

    function overscanDownwards(bottomIndex: number, bottomBlank: number, isFromScrollEvent = false, maxRenderHeight = 0, scrollDirection?: 'up' | 'down') {
      let bufferSize: number

      if (isFromScrollEvent && scrollDirection) {
        if (scrollDirection === 'down') {
          // 向下滚动时，向下缓冲区需要更大，确保向下滑动时有足够内容
          bufferSize = maxRenderHeight * DISTANCE_TO_BOTTOM_THRESHOLD_IN_VIEWPORTS
        } else {
          // 向上滚动时，向下缓冲区可以减少
          bufferSize = maxRenderHeight * 0.2
        }
      } else {
        // 正常滚动：适度缓冲
        bufferSize = OVERSCAN_SIZE * 2
      }

      let overscanSize = 0
      let overscanCount = 0
      while (overscanCount < rowCount - bottomIndex && overscanSize < bufferSize) {
        overscanSize += cache[bottomIndex + overscanCount]
        overscanCount += 1
      }
      return {
        bottomIndex: bottomIndex + overscanCount,
        bottomBlank: bottomBlank - overscanSize
      }
    }

    function getEstimatedTotalSize(rowCount: number) {
      return sum(cache) + (rowCount - cache.length) * estimatedRowHeight
    }

    function setRowCount(count: number) {
      // 将 cache 的长度设置为 count
      if (count < cache.length) {
        cache.length = count
      } else {
        const prevSize = cache.length
        cache.length = count
        cache.fill(estimatedRowHeight, prevSize)
      }
    }
  }

  function updateRow(index: number, offset: number, size: number) {
    cache[index] = size
  }

  return {
    getRenderRange,
    updateRow,
    // 导出 cache，方便调试；上层在实际使用时 并不需要使用 cache 字段
    cache
  }
}
