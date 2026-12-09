/** 预览画布渲染倍率上限（覆盖常见高分屏及日常放大，避免高倍缩放撑爆画布） */
export const MAX_PREVIEW_SCALE = 4
/** 单张预览画布最大像素数（约 4096 × 4096，对应 RGBA 约 64 MB） */
export const MAX_PREVIEW_CANVAS_PIXELS = 16_777_216
/** 单张预览画布单边最大像素尺寸 */
export const MAX_PREVIEW_CANVAS_DIM = 8192

export interface PreviewPaintTarget {
  index: number
  cssW: number
  cssH: number
  visible: boolean
  paintedScale: number | null
  painting: Promise<void> | null
  left: { canvas: HTMLCanvasElement }
  right: { canvas: HTMLCanvasElement }
}

export interface PreviewPainterOptions {
  getDevicePixelRatio: () => number
  renderPage: (pageIndex: number, canvas: HTMLCanvasElement, scale: number) => Promise<void>
  onError: (error: unknown) => void
  createCanvas?: () => HTMLCanvasElement
}

/** 计算受倍率上限与单页画布像素/边长上限约束的预览渲染倍率 */
export function computePreviewScale(devicePixelRatio: number, cssW: number, cssH: number): number {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1
  let scale = Math.min(dpr + 1, MAX_PREVIEW_SCALE)
  if (Number.isFinite(cssW) && cssW > 0 && Number.isFinite(cssH) && cssH > 0) {
    const pixelBound = Math.sqrt(MAX_PREVIEW_CANVAS_PIXELS / (cssW * cssH))
    const dimBound = MAX_PREVIEW_CANVAS_DIM / Math.max(cssW, cssH)
    scale = Math.min(scale, pixelBound, dimBound)
  }
  return scale
}

/** 管理 PDF 双栏预览画布的渲染、缩放重绘、离屏释放与失败隔离 */
export function createPreviewPainter(options: PreviewPainterOptions): {
  paint: (st: PreviewPaintTarget) => Promise<void>
  release: (st: PreviewPaintTarget) => void
} {
  function release(st: PreviewPaintTarget): void {
    st.left.canvas.width = st.left.canvas.height = 0
    st.right.canvas.width = st.right.canvas.height = 0
    st.paintedScale = null
  }

  function copyCanvas(st: PreviewPaintTarget, source: HTMLCanvasElement): void {
    for (const target of [st.left.canvas, st.right.canvas]) {
      target.width = source.width
      target.height = source.height
      const ctx = target.getContext("2d")
      if (!ctx) throw new Error("无法获取预览画布 2D 上下文")
      ctx.drawImage(source, 0, 0)
      target.style.width = `${st.cssW}px`
      target.style.height = `${st.cssH}px`
    }
  }

  function targetScaleFor(st: PreviewPaintTarget): number {
    return computePreviewScale(options.getDevicePixelRatio(), st.cssW, st.cssH)
  }

  function paint(st: PreviewPaintTarget): Promise<void> {
    if (st.painting) return st.painting
    if (!st.visible) return Promise.resolve()
    if (st.paintedScale === targetScaleFor(st)) return Promise.resolve()

    let finished = false
    const painting = (async () => {
      const canvas = (options.createCanvas ?? (() => document.createElement("canvas")))()
      try {
        while (st.paintedScale !== targetScaleFor(st)) {
          const scale = targetScaleFor(st)
          await options.renderPage(st.index, canvas, scale)
          if (!st.visible) return
          if (scale === targetScaleFor(st)) {
            copyCanvas(st, canvas)
            st.paintedScale = scale
          }
        }
      } catch (error) {
        release(st)
        options.onError(error)
      } finally {
        canvas.width = canvas.height = 0
        finished = true
        st.painting = null
        if (!st.visible) release(st)
      }
    })()
    if (!finished) st.painting = painting
    return painting
  }

  return { paint, release }
}
