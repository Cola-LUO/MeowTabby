/** @vitest-environment jsdom */
import type { PreviewPaintTarget } from "../preview-paint"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  computePreviewScale,
  createPreviewPainter,
  MAX_PREVIEW_CANVAS_DIM,
  MAX_PREVIEW_CANVAS_PIXELS,
  MAX_PREVIEW_SCALE,
} from "../preview-paint"

function createTarget(index: number, overrides?: Partial<PreviewPaintTarget>): PreviewPaintTarget {
  return {
    index,
    cssW: 595,
    cssH: 842,
    visible: true,
    paintedScale: null,
    painting: null,
    left: { canvas: document.createElement("canvas") },
    right: { canvas: document.createElement("canvas") },
    ...overrides,
  }
}

function createDeferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

describe("preview-paint", () => {
  let drawImageMock: ReturnType<typeof vi.fn<(...args: unknown[]) => void>>

  beforeEach(() => {
    drawImageMock = vi.fn<(...args: unknown[]) => void>()
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => ({
      drawImage: drawImageMock,
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("caps preview scale on high zoom and oversized pages", () => {
    expect(computePreviewScale(1, 595, 842)).toBe(2)
    expect(computePreviewScale(2, 595, 842)).toBe(3)
    expect(computePreviewScale(3, 595, 842)).toBe(4)
    expect(computePreviewScale(4, 595, 842)).toBe(MAX_PREVIEW_SCALE)
    expect(computePreviewScale(10, 595, 842)).toBe(MAX_PREVIEW_SCALE)
    expect(computePreviewScale(0.5, 595, 842)).toBe(1.5)
    expect(computePreviewScale(0, 595, 842)).toBe(2)
    expect(computePreviewScale(-2, 595, 842)).toBe(2)
    expect(computePreviewScale(Number.NaN, 595, 842)).toBe(2)

    const posterScale = computePreviewScale(4, 2400, 3400)
    expect(posterScale).toBeLessThan(MAX_PREVIEW_SCALE)
    expect(Math.round(2400 * posterScale) * Math.round(3400 * posterScale)).toBeLessThanOrEqual(
      MAX_PREVIEW_CANVAS_PIXELS,
    )

    const tallScale = computePreviewScale(4, 500, 10000)
    expect(tallScale).toBeLessThan(MAX_PREVIEW_SCALE)
    expect(Math.round(10000 * tallScale)).toBeLessThanOrEqual(MAX_PREVIEW_CANVAS_DIM)
  })

  it("isolates initial preview paint failures from sequential page processing", async () => {
    const scratchCanvases: HTMLCanvasElement[] = []
    const onError = vi.fn<(error: unknown) => void>()
    const page1Error = new Error("canvas allocation failed")
    const painter = createPreviewPainter({
      getDevicePixelRatio: () => 4,
      createCanvas: () => {
        const canvas = document.createElement("canvas")
        scratchCanvases.push(canvas)
        return canvas
      },
      renderPage: async (pageIndex, canvas) => {
        canvas.width = 2380
        canvas.height = 3368
        if (pageIndex === 1) throw page1Error
      },
      onError,
    })

    const page1 = createTarget(1)
    const page2 = createTarget(2)
    const processed: number[] = []

    for (const page of [page1, page2]) {
      processed.push(page.index)
      await painter.paint(page)
    }

    expect(processed).toEqual([1, 2])
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith(page1Error)
    expect(scratchCanvases).toHaveLength(2)
    expect(scratchCanvases[0]!.width).toBe(0)
    expect(scratchCanvases[0]!.height).toBe(0)
    expect(page1.left.canvas.width).toBe(0)
    expect(page1.left.canvas.height).toBe(0)
    expect(page1.right.canvas.width).toBe(0)
    expect(page1.right.canvas.height).toBe(0)
    expect(page1.paintedScale).toBeNull()
    expect(page1.painting).toBeNull()

    expect(page2.paintedScale).toBe(4)
    expect(page2.left.canvas.width).toBe(2380)
    expect(page2.left.canvas.height).toBe(3368)
    expect(page2.right.canvas.width).toBe(2380)
    expect(page2.right.canvas.height).toBe(3368)
  })

  it("clears both target canvases and reports error when copyCanvas fails to get 2d context", async () => {
    const onError = vi.fn<(error: unknown) => void>()
    const painter = createPreviewPainter({
      getDevicePixelRatio: () => 2,
      renderPage: async (_pageIndex, canvas) => {
        canvas.width = 1785
        canvas.height = 2526
      },
      onError,
    })

    const page = createTarget(1)
    vi.spyOn(page.right.canvas, "getContext").mockReturnValue(null)

    await expect(painter.paint(page)).resolves.toBeUndefined()

    expect(onError).toHaveBeenCalledTimes(1)
    expect(page.left.canvas.width).toBe(0)
    expect(page.left.canvas.height).toBe(0)
    expect(page.right.canvas.width).toBe(0)
    expect(page.right.canvas.height).toBe(0)
    expect(page.paintedScale).toBeNull()
  })

  it("retries with updated bounded scale during in-flight render and skips redundant repaint above cap", async () => {
    let dpr = 2
    const firstRender = createDeferred()
    const renderCalls: number[] = []
    let scratchCanvas: HTMLCanvasElement | null = null

    const painter = createPreviewPainter({
      getDevicePixelRatio: () => dpr,
      createCanvas: () => {
        scratchCanvas = document.createElement("canvas")
        return scratchCanvas
      },
      renderPage: async (_pageIndex, canvas, scale) => {
        renderCalls.push(scale)
        canvas.width = Math.round(595 * scale)
        canvas.height = Math.round(842 * scale)
        if (renderCalls.length === 1) await firstRender.promise
      },
      onError: vi.fn<(error: unknown) => void>(),
    })

    const page = createTarget(1)
    const pending = painter.paint(page)
    dpr = 4
    firstRender.resolve()
    await pending

    expect(renderCalls).toEqual([3, 4])
    expect(drawImageMock).toHaveBeenCalledTimes(2)
    expect(page.paintedScale).toBe(4)
    expect(scratchCanvas!.width).toBe(0)
    expect(scratchCanvas!.height).toBe(0)

    dpr = 6
    await painter.paint(page)
    expect(renderCalls).toEqual([3, 4])
  })

  it("skips copying and clears canvases when page becomes hidden mid-render", async () => {
    const deferred = createDeferred()
    let scratchCanvas: HTMLCanvasElement | null = null
    const painter = createPreviewPainter({
      getDevicePixelRatio: () => 2,
      createCanvas: () => {
        scratchCanvas = document.createElement("canvas")
        return scratchCanvas
      },
      renderPage: async (_pageIndex, canvas) => {
        canvas.width = 1785
        canvas.height = 2526
        await deferred.promise
      },
      onError: vi.fn<(error: unknown) => void>(),
    })

    const page = createTarget(1)
    const pending = painter.paint(page)
    page.visible = false
    deferred.resolve()
    await pending

    expect(drawImageMock).not.toHaveBeenCalled()
    expect(page.left.canvas.width).toBe(0)
    expect(page.left.canvas.height).toBe(0)
    expect(page.right.canvas.width).toBe(0)
    expect(page.right.canvas.height).toBe(0)
    expect(page.paintedScale).toBeNull()
    expect(scratchCanvas!.width).toBe(0)
    expect(scratchCanvas!.height).toBe(0)
  })
})
