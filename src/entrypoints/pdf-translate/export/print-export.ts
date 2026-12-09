/**
 * 打印式 PDF 导出（零依赖、真文本可选）。
 *
 * 路线：构建隐藏的 #print-root DOM → 注入 @media print 规则让它独占打印页 → window.print()。
 * 译文层保留为真 DOM（可选取、可搜索），原文 canvas 转 PNG 位图（toBlob + createObjectURL，
 * 避免 toDataURL 在大文档下的 base64 体积膨胀 + OOM 风险）。纸张尺寸按原 PDF 页比例定制
 * （@page size: Wmm Hmm，mm 精度高于 px）。
 *
 * 两种模式：
 *   - "translation"：仅右栏视觉（白底译文 + keep 区透出的原文）
 *   - "bilingual"  ：左栏原文 + 右栏译文，两栏并排一页
 */

/** 打印导出固定渲染倍率（与预览缩放及屏幕 DPR 解耦：3× ≈ 216 DPI，兼顾清晰度与内存） */
export const EXPORT_SCALE = 3

/** 单页导出数据（与 main.ts 内部 PageState 解耦） */
export interface ExportPageData {
  cssW: number
  cssH: number
  /** 将该页原文渲染到导出复用的离屏画布（按页现渲染、用完即清，避免全文导出保留多页画布） */
  renderCanvas: (canvas: HTMLCanvasElement) => Promise<void>
  sourceTextLayer: HTMLElement
  rightTransLayer: HTMLElement
}

/** 构建隐藏打印根容器；调用方保证所有需导出的页已走完推理 + 译文回填 */
export async function buildPrintRoot(
  pages: ExportPageData[],
  mode: "translation" | "bilingual",
  /** 每处理 N 页主动让出一次主线程，避免大文档阻塞 UI（默认 5） */
  yieldEvery = 5,
): Promise<{
  root: HTMLElement
  /** createObjectURL 生成的 blob URL 列表，window.print() 后统一 revoke */
  objectUrls: string[]
  pageCssW: number
  pageCssH: number
}> {
  const root = document.createElement("div")
  root.id = "print-root"
  // visibility:hidden + position:fixed 隐藏定位：打印前不出现在屏幕上，但 DOM 已完整渲染
  root.style.cssText = "position:fixed;left:-9999px;top:0;visibility:hidden"
  const objectUrls: string[] = []

  const first = pages[0]
  if (!first) return { root, objectUrls, pageCssW: 595, pageCssH: 842 }
  const pageCssW = first.cssW
  const pageCssH = first.cssH
  const scratchCanvas = document.createElement("canvas")

  try {
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i]!
      // 每 yieldEvery 页让出一次主线程：防止 300+ 页文档一次性 toBlob + DOM 构建卡 UI
      if (yieldEvery > 0 && i % yieldEvery === 0 && i > 0) {
        await new Promise<void>((r) => setTimeout(r, 0))
      }
      const wrapper = await buildPageWrapper(p, scratchCanvas, mode, objectUrls)
      root.appendChild(wrapper)
    }
  } catch (error) {
    for (const url of objectUrls) URL.revokeObjectURL(url)
    throw error
  } finally {
    scratchCanvas.width = scratchCanvas.height = 0
  }

  return { root, objectUrls, pageCssW, pageCssH }
}

/** 复用 PDF.js 的字形位置。完全透明的字可能被打印引擎省略。 */
function copySourceText(p: ExportPageData): HTMLElement {
  const layer = p.sourceTextLayer.cloneNode(true) as HTMLElement
  const angle = Number(layer.dataset.mainRotation || 0)
  const sideways = angle === 90 || angle === 270
  layer.style.width = `${sideways ? p.cssH : p.cssW}px`
  layer.style.height = `${sideways ? p.cssW : p.cssH}px`
  layer.style.transformOrigin = "0 0"
  const x = angle === 90 || angle === 180 ? p.cssW : 0
  const y = angle === 180 || angle === 270 ? p.cssH : 0
  layer.style.transform = `translate(${x}px, ${y}px) rotate(${angle}deg)`
  for (const span of layer.querySelectorAll<HTMLElement>("span")) {
    span.style.color = "rgba(0,0,0,0.004)"
  }
  return layer
}

/** 仅在导出副本中剔除白底下面的字。同一行横跨白底边缘时逐字判断。 */
function omitCoveredText(layer: HTMLElement, translations: HTMLElement): void {
  const covers = Array.from(translations.querySelectorAll<HTMLElement>(".trans-cluster"))
    .filter((box) => getComputedStyle(box).backgroundColor !== "rgba(0, 0, 0, 0)")
    .map((box) => box.getBoundingClientRect())
  for (const span of layer.querySelectorAll("span")) {
    const node = span.firstChild
    if (!(node instanceof Text)) continue
    const rect = span.getBoundingClientRect()
    const nearby = covers.filter(
      (b) =>
        b.left < rect.right && rect.left < b.right && b.top < rect.bottom && rect.top < b.bottom,
    )
    if (!nearby.length) continue
    if (
      nearby.some(
        (b) =>
          b.left <= rect.left &&
          b.right >= rect.right &&
          b.top <= rect.top &&
          b.bottom >= rect.bottom,
      )
    ) {
      span.remove()
      continue
    }
    const range = document.createRange()
    const parts = document.createDocumentFragment()
    let offset = 0
    for (const char of node.data) {
      range.setStart(node, offset)
      offset += char.length
      range.setEnd(node, offset)
      const bounds = range.getBoundingClientRect()
      const x = bounds.left + bounds.width / 2
      const y = bounds.top + bounds.height / 2
      if (nearby.some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)) {
        const hidden = document.createElement("i")
        hidden.style.font = "inherit"
        hidden.style.setProperty("visibility", "hidden", "important")
        hidden.textContent = char
        parts.append(hidden)
      } else {
        parts.append(char)
      }
    }
    span.replaceChildren(parts)
  }
}

/** 按页渲染离屏画布并立即编码为 Blob URL，确保画布像素在进入下一环节前释放 */
async function renderPageImageUrl(
  p: ExportPageData,
  scratchCanvas: HTMLCanvasElement,
  objectUrls: string[],
): Promise<string> {
  try {
    await p.renderCanvas(scratchCanvas)
    return await canvasToObjectUrl(scratchCanvas, objectUrls)
  } finally {
    scratchCanvas.width = scratchCanvas.height = 0
  }
}

/** 构建单页 DOM（内部 async：渲染 + canvas toBlob 是异步的） */
async function buildPageWrapper(
  p: ExportPageData,
  scratchCanvas: HTMLCanvasElement,
  mode: "translation" | "bilingual",
  objectUrls: string[],
): Promise<HTMLElement> {
  // pt→打印 px 缩放：pdf.js 的 cssW/cssH 是 PDF points（72/in），打印引擎按 CSS px（96/in）
  // 输出 PDF（1px=0.75pt）。外层布局尺寸与 @page 用 ×4/3 的 px、内层内容按原 px 排版再
  // transform:scale(4/3)，导出 PDF 的 MediaBox 恰好等于原 PDF 的 pt 尺寸，内容满页零缩水。
  const SCALE = 4 / 3
  const totalW = mode === "bilingual" ? p.cssW * 2 : p.cssW
  const totalH = p.cssH
  const pageImageUrl = await renderPageImageUrl(p, scratchCanvas, objectUrls)

  const wrapper = document.createElement("div")
  wrapper.className = "print-page-wrapper"
  wrapper.style.cssText =
    `position:relative;width:${totalW * SCALE}px;height:${totalH * SCALE}px;background:#fff;` +
    `overflow:hidden;break-after:page;margin:0;padding:0`

  const inner = document.createElement("div")
  inner.className = "print-page-inner"
  inner.style.cssText =
    `position:absolute;left:0;top:0;width:${totalW}px;height:${totalH}px;` +
    `transform:scale(${SCALE});transform-origin:0 0`
  wrapper.appendChild(inner)

  // 左栏（双语模式独占左半边）
  if (mode === "bilingual") {
    const leftPane = document.createElement("div")
    leftPane.className = "print-pane print-pane-left"
    leftPane.style.cssText = `position:absolute;left:0;top:0;width:${p.cssW}px;height:${p.cssH}px`
    const img = await objectUrlToImgElement(pageImageUrl, p.cssW, p.cssH)
    leftPane.append(img, copySourceText(p))
    inner.appendChild(leftPane)
  }

  // 右栏（两种模式都要，仅译文模式贴左边）
  const rightPane = document.createElement("div")
  rightPane.className = "print-pane print-pane-right"
  const rightLeft = mode === "bilingual" ? p.cssW : 0
  rightPane.style.cssText = `position:absolute;left:${rightLeft}px;top:0;width:${p.cssW}px;height:${p.cssH}px`

  // 右栏底层：canvas 原文图（keep 区域透出，译文 cluster 白底覆盖可翻译区）
  const rightCanvasImg = await objectUrlToImgElement(pageImageUrl, p.cssW, p.cssH)
  const source = copySourceText(p)
  rightPane.append(rightCanvasImg, source)

  // 右栏顶层：译文层 clone
  // transLayer 本身是 position:absolute;inset:0;z-index:10，clone 后相对于 rightPane 铺满
  const transClone = p.rightTransLayer.cloneNode(true) as HTMLElement
  transClone.style.visibility = "visible" // 父级 visibility:hidden 继承；clone 显式覆盖保证子元素可见
  rightPane.appendChild(transClone)

  inner.appendChild(rightPane)
  // 两层必须处于同一个已布局的页面中才能比较字和白底的位置。
  wrapper.style.position = "fixed"
  wrapper.style.left = "-99999px"
  document.body.appendChild(wrapper)
  try {
    omitCoveredText(source, transClone)
  } finally {
    wrapper.remove()
    wrapper.style.position = "relative"
    wrapper.style.left = ""
  }
  return wrapper
}

/** canvas → Blob URL（toBlob + createObjectURL：零 base64 膨胀，双语模式单页仅编码一次） */
async function canvasToObjectUrl(canvas: HTMLCanvasElement, objectUrls: string[]): Promise<string> {
  const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"))
  if (!blob) throw new Error("canvas.toBlob 返回空（导出失败）")
  const url = URL.createObjectURL(blob)
  objectUrls.push(url)
  return url
}

/** Blob URL → <img>：返回前 await img.decode()，保证后续 window.print() 时图片已完全解码，不会打出空白页 */
async function objectUrlToImgElement(
  url: string,
  cssW: number,
  cssH: number,
): Promise<HTMLImageElement> {
  const img = document.createElement("img")
  img.src = url
  // 保证图像解码完成再返回——否则 window.print() 可能打出空白页（尤其大文档图片尚未 load）
  try {
    await img.decode()
  } catch {
    // Safari 不支持 img.decode()，用 onload 兜底
    await new Promise<void>((resolve) => {
      img.onload = () => resolve()
      // 已经 onload 过的情况（createObjectURL 从缓存瞬间取到）
      if (img.complete) resolve()
    })
  }
  img.style.cssText = `position:absolute;left:0;top:0;width:${cssW}px;height:${cssH}px;display:block`
  return img
}

/** 注入 @media print 规则。
 *  所有关键属性必须 !important：#print-root 的隐藏定位是内联样式，普通规则压不过它
 *  （2026-09-24 实测归因：print 媒体下 computedPosition 仍是 fixed、computedLeft 仍 -9999px，
 *  打印全空白）。#print-root 改 static 回文档流，分页由每页 wrapper 的 break-after 驱动。
 *  @page 用 px：wrapper 布局尺寸已是 ×4/3 的打印 px（见 buildPageWrapper），恰好铺满整页。 */
function injectPrintRules(
  pageCssW: number,
  pageCssH: number,
  mode: "translation" | "bilingual",
): HTMLStyleElement {
  const SCALE = 4 / 3
  const printW = (mode === "bilingual" ? pageCssW * 2 : pageCssW) * SCALE
  const printH = pageCssH * SCALE
  const style = document.createElement("style")
  style.id = "print-export-rules"
  style.textContent = `
    @page { size: ${printW}px ${printH}px; margin: 0; }
    @media print {
      html, body { margin: 0 !important; padding: 0 !important; }
      body > *:not(#print-root) { display: none !important; }
      #print-root {
        position: static !important;
        left: auto !important;
        top: auto !important;
        visibility: visible !important;
        width: auto !important;
      }
      #print-root * { visibility: visible !important; }
    }
  `
  document.head.appendChild(style)
  return style
}

/** 触发浏览器打印。清理挂在 afterprint（Chrome/Firefox）+ focus（Safari 兜底）上。
 *  打印期间把 body 其余子元素逐个 inline display:none（2026-09-24 实测：@media print 的
 *  body>* 选择器规则在打印引擎渲染中未生效——模拟 print 下 computed display 是 none，
 *  printToPDF 产物里 #app 的 canvas 仍被绘制；inline style 不依赖媒体查询，必然生效）。 */
export async function triggerPrint(
  root: HTMLElement,
  filename: string,
  pageCssW: number,
  pageCssH: number,
  mode: "translation" | "bilingual",
  objectUrls: string[],
): Promise<void> {
  const hiddenSiblings: Array<[HTMLElement, string]> = []
  for (const child of Array.from(document.body.children)) {
    if (child === root) continue
    const el = child as HTMLElement
    hiddenSiblings.push([el, el.style.cssText])
    el.style.display = "none"
  }
  document.body.appendChild(root)
  const rules = injectPrintRules(pageCssW, pageCssH, mode)

  const origTitle = document.title
  document.title = filename

  const cleanup = () => {
    try {
      document.body.removeChild(root)
    } catch {
      /* already removed */
    }
    try {
      document.head.removeChild(rules)
    } catch {
      /* already removed */
    }
    for (const [el, css] of hiddenSiblings) {
      el.style.cssText = css
    }
    for (const url of objectUrls) URL.revokeObjectURL(url)
    document.title = origTitle
  }

  const onAfterPrint = () => {
    window.removeEventListener("afterprint", onAfterPrint)
    window.removeEventListener("focus", onFocusFallback)
    cleanup()
  }
  const onFocusFallback = () => setTimeout(onAfterPrint, 300)
  window.addEventListener("afterprint", onAfterPrint)
  window.addEventListener("focus", onFocusFallback, { once: true })

  window.print()
}
