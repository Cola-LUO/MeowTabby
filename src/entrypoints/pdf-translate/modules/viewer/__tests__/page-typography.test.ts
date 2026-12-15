import type { AssignedBlock } from "@/modules/pdf-core/assign/assign"
import type { PdfFontFamily } from "@/modules/pdf-core/pdf/text-items"
import { describe, expect, it } from "vitest"
import {
  BODY_LINE_HEIGHT_CJK,
  BODY_LINE_HEIGHT_NON_CJK,
  BODY_START_RATIO_CJK,
  BODY_START_RATIO_NON_CJK,
  BODY_UNIFORM_FLOOR_SCALE,
  SINGLE_LINE_FONT_RATIO,
  TITLE_LINE_HEIGHT_CJK,
  TITLE_LINE_HEIGHT_NON_CJK,
  createDocumentFontPolicy,
  isCjkTargetLang,
  pageTypography,
  resolvePageBodyScale,
} from "../page-typography"
import { SINGLE_LINE_HEIGHT } from "../text-metrics"

function block(
  className: string,
  sizes: number[],
  opts: { text?: string; fontFamily?: PdfFontFamily } = {},
): AssignedBlock {
  return {
    region: { x1: 0, y1: 0, x2: 100, y2: 100, className, behavior: "translate", conf: 1 },
    behavior: "translate",
    minOrder: 0,
    paras: sizes.map((fontSize) => ({
      x: 0,
      y: 0,
      w: 100,
      h: fontSize,
      text: opts.text ?? "text",
      lineCount: 2,
      fontSize,
      lines: [],
      ...(opts.fontFamily ? { fontFamily: opts.fontFamily } : {}),
    })),
  }
}

describe("isCjkTargetLang", () => {
  it("兼容短码与 ISO 639-3 目标语码，空串默认按 CJK 处理", () => {
    expect(isCjkTargetLang()).toBe(true)
    expect(isCjkTargetLang("")).toBe(true)
    expect(isCjkTargetLang("zh")).toBe(true)
    expect(isCjkTargetLang("zh-CN")).toBe(true)
    expect(isCjkTargetLang("cmn")).toBe(true)
    expect(isCjkTargetLang("jpn")).toBe(true)
    expect(isCjkTargetLang("ko-KR")).toBe(true)
    expect(isCjkTargetLang("kor")).toBe(true)
    expect(isCjkTargetLang("en")).toBe(false)
    expect(isCjkTargetLang("eng")).toBe(false)
    expect(isCjkTargetLang("deu")).toBe(false)
  })
})

describe("pageTypography：强绑定行距与高起算字号", () => {
  it("CJK 目标语：多行正文 1.05× / 1.4，多行标题 1.05× / 1.25，相近标题共用字号", () => {
    const bodyA = block("plain text", [10, 10])
    const bodyB = block("plain text", [11])
    const titleA = block("title", [18])
    const titleB = block("title", [19])
    const titleLarge = block("title", [30])
    const style = pageTypography([bodyA, bodyB, titleA, titleB, titleLarge], { targetLang: "cmn" })

    expect(style.fontSizeFor(bodyA)).toBeCloseTo(10 * BODY_START_RATIO_CJK)
    expect(style.fontSizeFor(bodyB)).toBe(style.fontSizeFor(bodyA))
    expect(style.fontSizeFor(titleA)).toBeCloseTo(18.5 * BODY_START_RATIO_CJK)
    expect(style.fontSizeFor(titleB)).toBe(style.fontSizeFor(titleA))
    expect(style.fontSizeFor(titleLarge)).toBeGreaterThan(style.fontSizeFor(titleA))

    expect(style.lineHeightFor(bodyA)).toBe(BODY_LINE_HEIGHT_CJK)
    expect(style.lineHeightFor(bodyB)).toBe(1.4)
    expect(style.lineHeightFor(titleA)).toBe(TITLE_LINE_HEIGHT_CJK)
    expect(style.lineHeightFor(titleB)).toBe(1.25)
  })

  it("严格单行盒按自身包络框 geo.h × 0.95 封顶，行高锁定 1.1", () => {
    const body = block("plain text", [10])
    const title = block("title", [18])
    const style = pageTypography([body, title], { targetLang: "zh" })

    expect(style.fontSizeFor(body, { singleLine: true, boxHeight: 10 })).toBeCloseTo(
      10 * SINGLE_LINE_FONT_RATIO,
    )
    expect(style.fontSizeFor(body, { singleLine: true, boxHeight: 8 })).toBeCloseTo(
      8 * SINGLE_LINE_FONT_RATIO,
    )
    expect(style.fontSizeFor(title, { singleLine: true, boxHeight: 18 })).toBeCloseTo(
      18 * SINGLE_LINE_FONT_RATIO,
    )
    expect(style.lineHeightFor(body, { singleLine: true, boxHeight: 10 })).toBe(SINGLE_LINE_HEIGHT)
    expect(style.lineHeightFor(title, { singleLine: true, boxHeight: 18 })).toBe(SINGLE_LINE_HEIGHT)
  })

  it("非 CJK 目标语切回保守档：多行 0.95×，正文行高 1.3，标题行高 1.2", () => {
    const body = block("plain text", [10])
    const title = block("title", [18])
    const style = pageTypography([body, title], { targetLang: "eng" })

    expect(style.fontSizeFor(body)).toBeCloseTo(10 * BODY_START_RATIO_NON_CJK)
    expect(style.fontSizeFor(title)).toBeCloseTo(18 * BODY_START_RATIO_NON_CJK)
    expect(style.lineHeightFor(body)).toBe(BODY_LINE_HEIGHT_NON_CJK)
    expect(style.lineHeightFor(title)).toBe(TITLE_LINE_HEIGHT_NON_CJK)
  })

  it("标题与正文分别遵循文档字体选择，非标题块随正文", () => {
    const body = block("plain text", [10])
    const caption = block("figure_caption", [9])
    const title = block("title", [16])
    const style = pageTypography([body, caption, title], {
      fonts: { body: "serif", title: "sans" },
    })

    expect(style.fontFamilyFor(body)).toBe("serif")
    expect(style.fontFamilyFor(caption)).toBe("serif")
    expect(style.fontFamilyFor(title)).toBe("sans")
  })
})

describe("createDocumentFontPolicy：整篇只锁定一次（标题黑体、正文衬线体兜底）", () => {
  it("第 1 页封面少正文不误锁；第 2 页有效正文锁定后，后续页面字体变化不翻车", () => {
    const policy = createDocumentFontPolicy()
    const coverTitle = block("title", [24], { text: "Paper Title", fontFamily: "sans" })
    const coverNote = block("plain text", [10], { text: "arXiv", fontFamily: "sans" })
    const p1 = policy.observe([coverTitle, coverNote])
    expect(p1).toEqual({ title: "sans", body: "serif" })

    const bodyLong = block("plain text", [10], {
      text: "This is a body paragraph with enough characters to lock document font.",
      fontFamily: "serif",
    })
    const p2 = policy.observe([bodyLong])
    expect(p2).toEqual({ title: "sans", body: "serif" })

    const p3 = policy.observe([
      block("title", [16], { text: "Appendix", fontFamily: "serif" }),
      block("plain text", [10], {
        text: "Another long section written in sans-serif later in the appendix.",
        fontFamily: "sans",
      }),
    ])
    expect(p3).toEqual({ title: "sans", body: "serif" })

    policy.reset()
    const afterReset = policy.observe([
      block("title", [16], { text: "Main Title", fontFamily: "serif" }),
      block("plain text", [10], {
        text: "Body text that clearly exceeds thirty non whitespace characters in sans.",
        fontFamily: "sans",
      }),
    ])
    expect(afterReset).toEqual({ title: "serif", body: "sans" })
  })

  it("无字体信号时，正文兜底 serif、标题兜底 sans", () => {
    const policy = createDocumentFontPolicy()
    const res = policy.observe([
      block("title", [16], { text: "Heading Without Font Metadata" }),
      block("plain text", [10], {
        text: "Body paragraph without identifiable font metadata exceeding thirty chars.",
      }),
    ])
    expect(res).toEqual({ title: "sans", body: "serif" })
  })
})

describe("resolvePageBodyScale：3B 带防连坐地板的页级收敛", () => {
  it("覆盖全部 6 种 3B 边界情形", () => {
    expect(BODY_UNIFORM_FLOOR_SCALE).toBe(0.9)
    expect(resolvePageBodyScale([])).toBeUndefined()
    expect(resolvePageBodyScale([1, 1, 1])).toBe(1)
    expect(resolvePageBodyScale([1, 0.95, 1])).toBe(0.95)
    expect(resolvePageBodyScale([1, 0.9, 1])).toBe(0.9)
    // 单个极端怪段 0.75 不拖累其余 1.0 的健康段
    expect(resolvePageBodyScale([1, 1, 1, 0.75])).toBe(1)
    // 混合：健康段统一到 0.95，怪段 0.75 独立保留
    expect(resolvePageBodyScale([1, 0.95, 0.75])).toBe(0.95)
    // 全部低于地板时返回 undefined（各自保留独立档位）
    expect(resolvePageBodyScale([0.85, 0.75, 0.65])).toBeUndefined()
  })
})

describe("pageTypography：同页正文与小字号参考文献分层", () => {
  it("同页混排 10pt 正文与大量 8pt 参考文献时，两者按 ±15% 各自取基准互不拉低", () => {
    const body = block("plain text", [10, 10, 10])
    const refs = block("plain text", [8, 8, 8, 8, 8, 8, 8, 8, 8])
    const typo = pageTypography([body, refs], { targetLang: "zh-CN" })

    expect(typo.fontSizeFor(body)).toBeCloseTo(10.5, 4)
    expect(typo.fontSizeFor(refs)).toBeCloseTo(8.4, 4)
  })
})
