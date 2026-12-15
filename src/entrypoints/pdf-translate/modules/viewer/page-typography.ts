import type { AssignedBlock } from "@/modules/pdf-core/assign/assign"
import type { PdfFontFamily } from "@/modules/pdf-core/pdf/text-items"
import { LINE_HEIGHT, SINGLE_LINE_HEIGHT } from "./text-metrics"

export const BODY_START_RATIO_CJK = 1.05
export const TITLE_START_RATIO_CJK = 1.05
export const BODY_LINE_HEIGHT_CJK = 1.4
export const TITLE_LINE_HEIGHT_CJK = 1.25

export const BODY_START_RATIO_NON_CJK = 0.95
export const TITLE_START_RATIO_NON_CJK = 0.95
export const BODY_LINE_HEIGHT_NON_CJK = LINE_HEIGHT
export const TITLE_LINE_HEIGHT_NON_CJK = 1.2

export const SINGLE_LINE_FONT_RATIO = 0.95
export const BODY_UNIFORM_FLOOR_SCALE = 0.9
export const BODY_FONT_LOCK_MIN_CHARS = 30

export interface DocumentFontChoice {
  body: PdfFontFamily
  title: PdfFontFamily
}

export interface DocumentFontPolicy {
  observe: (blocks: readonly AssignedBlock[]) => DocumentFontChoice
  current: () => DocumentFontChoice
  reset: () => void
}

export interface ClusterTypographyContext {
  singleLine?: boolean
  boxHeight?: number
}

export interface PageTypographyOptions {
  targetLang?: string
  fonts?: DocumentFontChoice
}

export interface PageTypography {
  fontSizeFor: (block: AssignedBlock, ctx?: ClusterTypographyContext) => number
  lineHeightFor: (block: AssignedBlock, ctx?: ClusterTypographyContext) => number
  fontFamilyFor: (block: AssignedBlock) => PdfFontFamily
  bodyUniformFloorScale: number
}

const CJK_LANG_RE = /^(?:zh|cmn|yue|zho|ja|jpn|ko|kor)(?:[-_]|$)/i

/** 判断目标语言是否为 CJK（空或未知缺省视为中文等 CJK 目标语）。 */
export function isCjkTargetLang(lang?: string): boolean {
  const trimmed = lang?.trim()
  if (!trimmed) return true
  return CJK_LANG_RE.test(trimmed)
}

function median(values: number[]): number {
  const sorted = values.filter((v) => v > 0).sort((a, b) => a - b)
  if (sorted.length === 0) return 0
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

function countFamilyChars(
  blocks: readonly AssignedBlock[],
  className: string,
): { total: number; serif: number; sans: number } {
  let total = 0
  let serif = 0
  let sans = 0
  for (const b of blocks) {
    if (b.behavior !== "translate" || b.region?.className !== className) continue
    for (const p of b.paras) {
      const len = p.text.replace(/\s+/g, "").length
      if (len === 0) continue
      total += len
      if (p.fontFamily === "serif") serif += len
      else if (p.fontFamily === "sans") sans += len
    }
  }
  return { total, serif, sans }
}

/** 整篇文档只判一次字体（首次有效出现即锁定），防止跨页跳变；标题黑体兜底、正文衬线体兜底。 */
export function createDocumentFontPolicy(): DocumentFontPolicy {
  let body: PdfFontFamily = "serif"
  let title: PdfFontFamily = "sans"
  let bodyLocked = false
  let titleLocked = false

  return {
    observe(blocks) {
      if (!bodyLocked) {
        const { total, serif, sans } = countFamilyChars(blocks, "plain text")
        if (total >= BODY_FONT_LOCK_MIN_CHARS) {
          body = serif + sans > 0 ? (serif >= sans ? "serif" : "sans") : "serif"
          bodyLocked = true
        }
      }
      if (!titleLocked) {
        const { total, serif, sans } = countFamilyChars(blocks, "title")
        if (total > 0) {
          title = serif + sans > 0 ? (serif > sans ? "serif" : "sans") : "sans"
          titleLocked = true
        }
      }
      return { body, title }
    },
    current: () => ({ body, title }),
    reset() {
      body = "serif"
      title = "sans"
      bodyLocked = false
      titleLocked = false
    },
  }
}

/** 3B 带防连坐地板的页级正文统一档位：仅对不低于地板档的段落取最小值，极端怪段独立保留。 */
export function resolvePageBodyScale(
  scales: readonly number[],
  floorScale = BODY_UNIFORM_FLOOR_SCALE,
): number | undefined {
  const inBand = scales.filter((s) => Number.isFinite(s) && s >= floorScale - 1e-6)
  if (inBand.length === 0) return undefined
  return Math.min(...inBand)
}

function similarMedian(sizes: readonly number[], own: number): number {
  const similar = sizes.filter((size) => Math.abs(size - own) <= own * 0.15)
  return median(similar) || own
}

/** 本页正文按相近字号（±15%）分组共用起算字号与绑定行高，避免小字号文献/脚注拉低主正文；单行按包络框封顶。 */
export function pageTypography(
  blocks: AssignedBlock[],
  options: PageTypographyOptions = {},
): PageTypography {
  const cjk = isCjkTargetLang(options.targetLang)
  const fonts: DocumentFontChoice = options.fonts ?? { body: "serif", title: "sans" }
  const bodyStartRatio = cjk ? BODY_START_RATIO_CJK : BODY_START_RATIO_NON_CJK
  const titleStartRatio = cjk ? TITLE_START_RATIO_CJK : TITLE_START_RATIO_NON_CJK
  const bodyLineHeight = cjk ? BODY_LINE_HEIGHT_CJK : BODY_LINE_HEIGHT_NON_CJK
  const titleLineHeight = cjk ? TITLE_LINE_HEIGHT_CJK : TITLE_LINE_HEIGHT_NON_CJK

  const translated = blocks.filter((b) => b.behavior === "translate" && b.paras.length > 0)
  const bodySizes = translated
    .filter((b) => b.region?.className === "plain text")
    .flatMap((b) => b.paras.map((p) => p.fontSize))
  const titleSizes = translated
    .filter((b) => b.region?.className === "title")
    .map((b) => median(b.paras.map((p) => p.fontSize)))

  return {
    fontSizeFor(block, ctx) {
      const own = median(block.paras.map((p) => p.fontSize)) || 12
      let ref = own
      let ratio = bodyStartRatio
      if (block.region?.className === "plain text") {
        ref = similarMedian(bodySizes, own)
      } else if (block.region?.className === "title") {
        ref = similarMedian(titleSizes, own)
        ratio = titleStartRatio
      }
      const multiSize = Math.max(ref * ratio, 6)
      if (ctx?.singleLine) {
        const ceiling =
          ctx.boxHeight && ctx.boxHeight > 0
            ? ctx.boxHeight * SINGLE_LINE_FONT_RATIO
            : ref * SINGLE_LINE_FONT_RATIO
        return Math.max(1, Math.min(multiSize, ceiling))
      }
      return multiSize
    },
    lineHeightFor(block, ctx) {
      if (ctx?.singleLine) return SINGLE_LINE_HEIGHT
      if (block.region?.className === "title") return titleLineHeight
      return bodyLineHeight
    },
    fontFamilyFor(block) {
      return block.region?.className === "title" ? fonts.title : fonts.body
    },
    bodyUniformFloorScale: BODY_UNIFORM_FLOOR_SCALE,
  }
}
