import type { RefObject } from "react"
import { useEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"

// Guard against Chromium's initial 25x25 auto-resize probe frame so we never
// lock the popup to a collapsed height before the browser finishes resizing.
export const MIN_VALID_POPUP_VIEWPORT_HEIGHT = 120
const SETTLE_DELAY_MS = 80

export interface ConstrainedPopupHeightInput {
  currentLockedHeight: number | null
  viewportHeight: number
  documentScrollHeight: number
  naturalContentHeight: number
}

export function resolveConstrainedPopupHeight({
  currentLockedHeight,
  viewportHeight,
  documentScrollHeight,
  naturalContentHeight,
}: ConstrainedPopupHeightInput): number | null {
  const flooredViewportHeight = Math.floor(viewportHeight)
  if (flooredViewportHeight < MIN_VALID_POPUP_VIEWPORT_HEIGHT || naturalContentHeight <= 0) {
    return currentLockedHeight
  }

  if (currentLockedHeight === null) {
    if (documentScrollHeight > flooredViewportHeight + 1) {
      return flooredViewportHeight
    }
    return null
  }

  if (naturalContentHeight <= currentLockedHeight) {
    return null
  }

  if (flooredViewportHeight < currentLockedHeight) {
    return flooredViewportHeight
  }

  if (flooredViewportHeight > currentLockedHeight + 1) {
    return null
  }

  return currentLockedHeight
}

function getViewportHeight(): number {
  return window.visualViewport?.height ?? document.documentElement.clientHeight
}

export function usePopupConstrainedHeight(
  contentRef: RefObject<HTMLDivElement | null>,
  footerRef: RefObject<HTMLDivElement | null>,
): number | null {
  const [constrainedHeight, setConstrainedHeight] = useState<number | null>(null)
  const constrainedHeightRef = useRef<number | null>(null)
  const lastDprRef = useRef<number>(
    typeof window === "undefined" ? 1 : window.devicePixelRatio || 1,
  )

  useEffect(() => {
    let settleTimer: number | null = null

    const clearSettleTimer = () => {
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer)
        settleTimer = null
      }
    }

    const getNaturalContentHeight = () => {
      const contentEl = contentRef.current
      const footerEl = footerRef.current
      if (!contentEl || !footerEl) {
        return 0
      }
      return Math.ceil(
        contentEl.getBoundingClientRect().height + footerEl.getBoundingClientRect().height,
      )
    }

    const syncHeight = (beforePaint = false) => {
      const nextHeight = resolveConstrainedPopupHeight({
        currentLockedHeight: constrainedHeightRef.current,
        viewportHeight: getViewportHeight(),
        documentScrollHeight: document.documentElement.scrollHeight,
        naturalContentHeight: getNaturalContentHeight(),
      })
      if (nextHeight !== constrainedHeightRef.current) {
        const justLocked = constrainedHeightRef.current === null && nextHeight !== null
        constrainedHeightRef.current = nextHeight
        if (beforePaint && justLocked) {
          // 锁高时浏览器正在调整外框尺寸，直接提交可避免多等一轮渲染。
          flushSync(() => setConstrainedHeight(nextHeight))
        } else {
          setConstrainedHeight(nextHeight)
        }
      }
    }

    const scheduleSettleCheck = () => {
      clearSettleTimer()
      settleTimer = window.setTimeout(() => {
        settleTimer = null
        syncHeight()
      }, SETTLE_DELAY_MS)
    }

    const handleResize = () => {
      clearSettleTimer()
      const currentDpr = window.devicePixelRatio || 1
      const zoomedOut = currentDpr < lastDprRef.current - 0.01
      lastDprRef.current = currentDpr

      if (constrainedHeightRef.current !== null && zoomedOut) {
        constrainedHeightRef.current = null
        setConstrainedHeight(null)
        scheduleSettleCheck()
        return
      }

      syncHeight(true)
    }

    const resizeObserver = new ResizeObserver(() => {
      if (constrainedHeightRef.current !== null) {
        syncHeight()
        return
      }
      scheduleSettleCheck()
    })

    if (contentRef.current) {
      resizeObserver.observe(contentRef.current)
    }
    if (footerRef.current) {
      resizeObserver.observe(footerRef.current)
    }

    window.addEventListener("resize", handleResize)
    window.visualViewport?.addEventListener("resize", handleResize)
    scheduleSettleCheck()

    return () => {
      clearSettleTimer()
      resizeObserver.disconnect()
      window.removeEventListener("resize", handleResize)
      window.visualViewport?.removeEventListener("resize", handleResize)
    }
  }, [contentRef, footerRef])

  return constrainedHeight
}
