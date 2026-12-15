import { describe, expect, it } from "vitest"
import { SINGLE_LINE_HEIGHT, solveClusterLayout } from "../cluster-layout"
import { SCALE_STEPS } from "../fit-text"
import { LINE_HEIGHT } from "../text-metrics"

const base = { width: 100, baseFontSize: 10 } // 10px 字 → 每行 10 个中文字；单行高 13px

describe("solveClusterLayout 阶段2：短译文拉行高填满原位高（缺陷 ①）", () => {
  it("2 行译文 / 原位高 52 → 行高被拉高、盒高 = 原位高、不溢出", () => {
    const r = solveClusterLayout({ ...base, text: "中".repeat(20), minHeight: 52, availHeight: 52 })
    expect(r.scale).toBe(1)
    expect(r.lineHeight).toBeGreaterThan(LINE_HEIGHT)
    expect(r.height).toBeCloseTo(52)
    expect(r.overflow).toBe(false)
  })

  it("单行译文不动行高，盒高 = 原位高", () => {
    const r = solveClusterLayout({ ...base, text: "中".repeat(5), minHeight: 52, availHeight: 52 })
    expect(r.lineHeight).toBe(LINE_HEIGHT)
    expect(r.height).toBeCloseTo(52)
  })

  it("内容本就填满原位高 → 行高不动、盒高 = 内容高", () => {
    const r = solveClusterLayout({
      ...base,
      text: "中".repeat(40),
      minHeight: 49,
      availHeight: 200,
    })
    expect(r.lineHeight).toBe(LINE_HEIGHT)
    expect(r.height).toBeCloseTo(49)
  })
})

describe("solveClusterLayout：指定 lineHeight（实测复核用，跳过阶段 2 自适应拉高）", () => {
  it("指定行高后不再自适应拉高：盒高仍 = 原位高", () => {
    const pulled = solveClusterLayout({
      ...base,
      text: "中".repeat(20),
      minHeight: 52,
      availHeight: 52,
    })
    const fixed = solveClusterLayout({
      ...base,
      text: "中".repeat(20),
      minHeight: 52,
      availHeight: 52,
      lineHeight: LINE_HEIGHT,
    })
    expect(pulled.lineHeight).toBeGreaterThan(LINE_HEIGHT)
    expect(fixed.lineHeight).toBe(LINE_HEIGHT)
    expect(fixed.height).toBeCloseTo(52)
  })

  it("指定行高越小，内容高越小（复核逐档降行高的依据）", () => {
    const text = "中".repeat(20)
    const hi = solveClusterLayout({ ...base, text, minHeight: 52, availHeight: 52, lineHeight: 2 })
    const lo = solveClusterLayout({
      ...base,
      text,
      minHeight: 52,
      availHeight: 52,
      lineHeight: 1.5,
    })
    expect(lo.contentHeight).toBeLessThan(hi.contentHeight)
  })

  it("锁档位 + 指定行高：只降行高、字号不动", () => {
    const r = solveClusterLayout({
      ...base,
      text: "中".repeat(20),
      minHeight: 52,
      availHeight: 52,
      startScale: 1,
      scales: [1],
      lineHeight: 1.5,
    })
    expect(r.scale).toBe(1)
    expect(r.lineHeight).toBe(1.5)
  })
})

describe("solveClusterLayout 阶段1：长译文只缩字号不放", () => {
  it("装不下 → 降档，盒高 = 内容高（≤ 可用高）", () => {
    const r = solveClusterLayout({ ...base, text: "中".repeat(60), minHeight: 13, availHeight: 52 })
    expect(r.scale).toBeLessThan(1)
    expect(r.height).toBeLessThanOrEqual(52)
    expect(r.overflow).toBe(false)
  })

  it("档位到下限仍装不下 → overflow=true 且盒高 = 可用高（绝不越界）", () => {
    const r = solveClusterLayout({
      ...base,
      text: "中".repeat(400),
      minHeight: 13,
      availHeight: 52,
    })
    expect(r.scale).toBe(SCALE_STEPS[SCALE_STEPS.length - 1])
    expect(r.overflow).toBe(true)
    expect(r.height).toBeCloseTo(52)
  })

  it("startScale 是上界：合并组已降到 0.81 → 求解器不得升回 1", () => {
    const r = solveClusterLayout({
      ...base,
      text: "中".repeat(20),
      minHeight: 52,
      availHeight: 52,
      startScale: 0.81,
    })
    expect(r.scale).toBeLessThanOrEqual(0.81)
  })

  it("盒高恒 ≤ 可用高（结构保证，不靠事后补救）", () => {
    for (const avail of [13, 26, 52, 130]) {
      for (const len of [5, 20, 60, 200, 800]) {
        const r = solveClusterLayout({
          ...base,
          text: "中".repeat(len),
          minHeight: 13,
          availHeight: avail,
        })
        expect(r.height).toBeLessThanOrEqual(avail + 1e-6)
      }
    }
  })

  it("空译文 → 不溢出、盒高 = 原位高", () => {
    const r = solveClusterLayout({ ...base, text: "", minHeight: 26, availHeight: 52 })
    expect(r.overflow).toBe(false)
    expect(r.height).toBeCloseTo(26)
  })

  it("拉行高后内容高不超原位高（两阶段不打架）", () => {
    const r = solveClusterLayout({ ...base, text: "中".repeat(20), minHeight: 52, availHeight: 52 })
    expect(r.contentHeight).toBeLessThanOrEqual(52 + 1e-6)
  })
})

describe("solveClusterLayout：严格单行紧凑行高（方案一）", () => {
  it("原文单行 + 译文单行 → 不因 1.3 倍行距误降档，使用紧凑行高 1.1", () => {
    const r = solveClusterLayout({
      width: 100,
      baseFontSize: 9,
      minHeight: 10,
      availHeight: 10,
      lineHeight: 1.45,
      singleLine: true,
      text: "缩放点积注意力",
    })
    expect(r.scale).toBe(1)
    expect(r.lineHeight).toBe(SINGLE_LINE_HEIGHT)
    expect(r.height).toBeCloseTo(10)
    expect(r.overflow).toBe(false)
  })

  it("相近字号归组导致 baseFontSize 略高于 0.9H（如 9.54 vs 10）→ 仍保持 scale=1、不溢出", () => {
    const r = solveClusterLayout({
      width: 100,
      baseFontSize: 9.54,
      minHeight: 10,
      availHeight: 10,
      lineHeight: 1.4,
      singleLine: true,
      text: "多头注意力",
    })
    expect(r.scale).toBe(1)
    expect(r.lineHeight).toBe(SINGLE_LINE_HEIGHT)
    expect(r.height).toBeCloseTo(10)
    expect(r.overflow).toBe(false)
  })

  it("原文单行但译文超宽折行 → 正常降档，缩回 1 行即停；仍多行则 overflow=true", () => {
    const fitsAt09 = solveClusterLayout({
      width: 90,
      baseFontSize: 9,
      minHeight: 10,
      availHeight: 10,
      singleLine: true,
      text: "中".repeat(11), // 11*9=99>90(2行), 11*8.1=89.1<=90(1行)
    })
    expect(fitsAt09.scale).toBe(0.9)
    expect(fitsAt09.lineHeight).toBe(SINGLE_LINE_HEIGHT)
    expect(fitsAt09.overflow).toBe(false)

    const stillMulti = solveClusterLayout({
      width: 40,
      baseFontSize: 9,
      minHeight: 10,
      availHeight: 10,
      singleLine: true,
      text: "中".repeat(20),
    })
    expect(stillMulti.scale).toBe(SCALE_STEPS[SCALE_STEPS.length - 1])
    expect(stillMulti.overflow).toBe(true)
    expect(stillMulti.height).toBeCloseTo(10)
  })

  it("2 行原文 → 1 行译文（singleLine=false）完全保持原有多行口径不变", () => {
    const r = solveClusterLayout({
      width: 120,
      baseFontSize: 9,
      minHeight: 22,
      availHeight: 22,
      lineHeight: 1.45,
      singleLine: false,
      text: "量，输出计算为值的加权和",
    })
    expect(r.scale).toBe(1)
    expect(r.lineHeight).toBe(1.45)
    expect(r.height).toBeCloseTo(22)
  })

  it("DOM 复核传入更低行高（1.0）→ 保留更低值 1.0", () => {
    const r = solveClusterLayout({
      width: 100,
      baseFontSize: 9,
      minHeight: 10,
      availHeight: 10,
      lineHeight: 1.0,
      singleLine: true,
      text: "单行标题",
    })
    expect(r.scale).toBe(1)
    expect(r.lineHeight).toBe(1.0)
  })
})

describe("solveClusterLayout：多行去首尾半行距回归保护", () => {
  it("2 行正文（Label Smoothing 类）：21px 原位高容纳 2 行 9px 译文，不缩字号", () => {
    const r = solveClusterLayout({
      width: 396,
      baseFontSize: 9,
      minHeight: 21,
      availHeight: 21,
      lineHeight: 1.3,
      singleLine: false,
      text: "標籤平滑：在訓練過程中，我們採用了標籤平滑值 cls = 0.1 [36]。這雖然會降低困惑度（因為模型會學到更多的不確定性），但可以提高準確率和 BLEU 分數。",
    })
    expect(r.scale).toBe(1)
    expect(r.overflow).toBe(false)
    expect(r.height).toBeCloseTo(21)
  })

  it("2 行标题（singleLine=false）：31px 原位高容纳 2 行 12.6px 译文，不缩字号", () => {
    const r = solveClusterLayout({
      width: 240,
      baseFontSize: 12.6,
      minHeight: 31,
      availHeight: 31,
      lineHeight: 1.35,
      singleLine: false,
      text: "第一行較長的章節標題內容\n第二行接續標題文字",
    })
    expect(r.scale).toBe(1)
    expect(r.overflow).toBe(false)
  })
})

describe("solveClusterLayout：强绑定行高校验与单行天花板保护", () => {
  it("传入绑定 lineHeight 导致 1.3 装得下但 1.4 装不下时，阶段 1 按 1.4 降档且锁住 1.4", () => {
    // 2 行 10px 字：lineHeight=1.3 -> 10+13=23 <= 23.5；lineHeight=1.4 -> 10+14=24 > 23.5
    // 降到 0.95 -> fs=9.5, 9.5+9.5*1.4=22.8 <= 23.5
    const r = solveClusterLayout({
      width: 100,
      baseFontSize: 10,
      minHeight: 23.5,
      availHeight: 23.5,
      lineHeight: 1.4,
      singleLine: false,
      text: "中".repeat(15),
    })
    expect(r.scale).toBe(0.95)
    expect(r.lineHeight).toBe(1.4)
    expect(r.overflow).toBe(false)
  })

  it("singleLine=true 但 baseFontSize > availHeight 时降档至 ≤ availHeight，仍超则 overflow=true", () => {
    const fit = solveClusterLayout({
      width: 200,
      baseFontSize: 12,
      minHeight: 10,
      availHeight: 10,
      singleLine: true,
      text: "短标题",
    })
    expect(fit.scale).toBe(0.8) // 12*0.85=10.2>10, 12*0.8=9.6<=10
    expect(fit.lineHeight).toBe(SINGLE_LINE_HEIGHT)
    expect(fit.overflow).toBe(false)

    const over = solveClusterLayout({
      width: 200,
      baseFontSize: 12,
      minHeight: 10,
      availHeight: 10,
      scales: [1],
      singleLine: true,
      text: "短标题",
    })
    expect(over.overflow).toBe(true)
    expect(over.height).toBeCloseTo(10)
  })
})
