/** @vitest-environment jsdom */
import type { MockInstance } from "vitest"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { buildPrintRoot, EXPORT_SCALE, type ExportPageData } from "../print-export"

function makeLayer(): HTMLElement {
  return document.createElement("div")
}

function makePage(renderCanvas: ExportPageData["renderCanvas"]): ExportPageData {
  return {
    cssW: 595,
    cssH: 842,
    renderCanvas,
    sourceTextLayer: makeLayer(),
    rightTransLayer: makeLayer(),
  }
}

describe("print-export", () => {
  const originalDecodeDescriptor = Object.getOwnPropertyDescriptor(
    HTMLImageElement.prototype,
    "decode",
  )
  let blobUrlSeq = 0
  let encodedSizes: Array<{ width: number; height: number }> = []
  let toBlobSpy: MockInstance<HTMLCanvasElement["toBlob"]>
  let revokeObjectUrlSpy: MockInstance<typeof URL.revokeObjectURL>

  beforeEach(() => {
    blobUrlSeq = 0
    encodedSizes = []

    Object.defineProperty(HTMLImageElement.prototype, "decode", {
      configurable: true,
      writable: true,
      value: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    })

    toBlobSpy = vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
      this: HTMLCanvasElement,
      callback: BlobCallback,
    ): void {
      encodedSizes.push({ width: this.width, height: this.height })
      callback(new Blob(["png"], { type: "image/png" }))
    })

    vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:mock-${++blobUrlSeq}`)
    revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
  })

  afterEach(() => {
    if (originalDecodeDescriptor) {
      Object.defineProperty(HTMLImageElement.prototype, "decode", originalDecodeDescriptor)
    } else {
      Reflect.deleteProperty(HTMLImageElement.prototype, "decode")
    }
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it("uses fixed EXPORT_SCALE independent of window.devicePixelRatio", async () => {
    expect(EXPORT_SCALE).toBe(3)

    for (const dpr of [0.5, 5]) {
      vi.stubGlobal("devicePixelRatio", dpr)
      vi.resetModules()
      const mod = await import("../print-export")
      expect(mod.EXPORT_SCALE).toBe(3)
    }
  })

  it("renders sequentially into one reused scratch canvas and clears it after each page", async () => {
    const seenCanvases: HTMLCanvasElement[] = []
    const entrySizes: Array<{ width: number; height: number }> = []
    const executionOrder: string[] = []

    const pages = [1, 2, 3].map((pageNumber) =>
      makePage(async (canvas) => {
        executionOrder.push(`start-${pageNumber}`)
        seenCanvases.push(canvas)
        entrySizes.push({ width: canvas.width, height: canvas.height })
        canvas.width = 1785
        canvas.height = 2526
        await Promise.resolve()
        executionOrder.push(`end-${pageNumber}`)
      }),
    )

    const result = await buildPrintRoot(pages, "translation", 0)

    expect(seenCanvases).toHaveLength(3)
    expect(new Set(seenCanvases).size).toBe(1)
    expect(entrySizes.slice(1)).toEqual([
      { width: 0, height: 0 },
      { width: 0, height: 0 },
    ])
    expect(encodedSizes).toEqual([
      { width: 1785, height: 2526 },
      { width: 1785, height: 2526 },
      { width: 1785, height: 2526 },
    ])
    expect(executionOrder).toEqual(["start-1", "end-1", "start-2", "end-2", "start-3", "end-3"])
    expect(seenCanvases[0]!.width).toBe(0)
    expect(seenCanvases[0]!.height).toBe(0)
    expect(result.objectUrls).toHaveLength(3)
  })

  it("encodes each page once in bilingual mode and shares one Blob URL across both panes", async () => {
    const pages = [1, 2].map(() =>
      makePage(async (canvas) => {
        canvas.width = 1785
        canvas.height = 2526
      }),
    )

    const result = await buildPrintRoot(pages, "bilingual", 0)

    expect(toBlobSpy).toHaveBeenCalledTimes(2)
    expect(result.objectUrls).toEqual(["blob:mock-1", "blob:mock-2"])

    const wrappers = result.root.querySelectorAll(".print-page-wrapper")
    expect(wrappers).toHaveLength(2)

    wrappers.forEach((wrapper, idx) => {
      const leftImg = wrapper.querySelector<HTMLImageElement>(".print-pane-left img")
      const rightImg = wrapper.querySelector<HTMLImageElement>(".print-pane-right img")
      const expectedUrl = result.objectUrls[idx]
      expect(leftImg?.getAttribute("src")).toBe(expectedUrl)
      expect(rightImg?.getAttribute("src")).toBe(expectedUrl)
      expect(leftImg?.style.width).toBe("595px")
      expect(leftImg?.style.height).toBe("842px")
      expect(rightImg?.style.width).toBe("595px")
      expect(rightImg?.style.height).toBe("842px")
    })
  })

  it("renders only the right pane in translation mode", async () => {
    const pages = [
      makePage(async (canvas) => {
        canvas.width = 1785
        canvas.height = 2526
      }),
    ]

    const result = await buildPrintRoot(pages, "translation", 0)

    expect(toBlobSpy).toHaveBeenCalledTimes(1)
    expect(result.objectUrls).toEqual(["blob:mock-1"])
    expect(result.root.querySelector(".print-pane-left")).toBeNull()

    const rightImg = result.root.querySelector<HTMLImageElement>(".print-pane-right img")
    expect(rightImg?.getAttribute("src")).toBe("blob:mock-1")
    expect(rightImg?.style.width).toBe("595px")
    expect(rightImg?.style.height).toBe("842px")
  })

  it("revokes created object URLs and clears scratch canvas when mid-export rendering fails", async () => {
    let capturedCanvas: HTMLCanvasElement | null = null
    const pages = [
      makePage(async (canvas) => {
        capturedCanvas = canvas
        canvas.width = 1785
        canvas.height = 2526
      }),
      makePage(async (canvas) => {
        capturedCanvas = canvas
        canvas.width = 100
        canvas.height = 100
        throw new Error("render failed")
      }),
    ]

    await expect(buildPrintRoot(pages, "bilingual", 0)).rejects.toThrow("render failed")

    expect(revokeObjectUrlSpy).toHaveBeenCalledTimes(1)
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:mock-1")
    expect(capturedCanvas).not.toBeNull()
    expect(capturedCanvas!.width).toBe(0)
    expect(capturedCanvas!.height).toBe(0)
  })
})
