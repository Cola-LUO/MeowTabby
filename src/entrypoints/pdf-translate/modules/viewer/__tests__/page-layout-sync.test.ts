import type { ClusterLayoutTarget, Unit } from "../trans-units"
/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest"
import { applyClusterLayout } from "../apply-cluster-layout"
import { type ClusterLayoutInput } from "../cluster-layout"
import {
  convergePageBodyScales,
  currentBoxScale,
  measureOverflowingBoxes,
  refitOverflowingUnits,
} from "../page-layout-sync"

function makeBox(opts: {
  width: number
  height: number
  baseFontSize: number
  lineHeight: number
  paddingBottom?: number
  text: string
  scale?: number
}): HTMLElement {
  const box = document.createElement("div")
  box.className = "trans-cluster"
  box.dataset.baseFontSize = String(opts.baseFontSize)
  box.dataset.minHeight = String(opts.height)
  box.dataset.availHeight = String(opts.height)
  box.textContent = opts.text
  if (opts.paddingBottom !== undefined) {
    box.style.paddingBottom = `${opts.paddingBottom}px`
  }
  const scale = opts.scale ?? 1
  applyClusterLayout(box, {
    scale,
    lineHeight: opts.lineHeight,
    height: opts.height,
    overflow: false,
    contentHeight: opts.height,
  })
  return box
}

/** 模拟浏览器 content-box 语义：clientHeight = height + paddingBottom；scrollHeight = 当前内容高 + paddingBottom */
function installBoxMetrics(box: HTMLElement, contentHeightFor: (box: HTMLElement) => number): void {
  const readPadBottom = () => Number.parseFloat(box.style.paddingBottom) || 0
  Object.defineProperty(box, "clientHeight", {
    configurable: true,
    get: () => (Number.parseFloat(box.style.height) || 0) + readPadBottom(),
  })
  Object.defineProperty(box, "scrollHeight", {
    configurable: true,
    get: () => contentHeightFor(box) + readPadBottom(),
  })
}

const layoutInputOf = (t: ClusterLayoutTarget, startScale?: number): ClusterLayoutInput => ({
  text: t.box.textContent ?? "",
  width: t.width,
  minHeight: t.minHeight,
  availHeight: t.availHeight,
  baseFontSize: t.baseFontSize,
  lineHeight: t.lineHeight,
  startScale,
  singleLine: t.singleLine,
})

function makeUnit(
  box: HTMLElement,
  opts: {
    pageIndex: number
    width: number
    height: number
    baseFontSize: number
    lineHeight: number
    bodyUniform?: boolean
    singleLine?: boolean
    refit?: (scale: number) => boolean
  },
): Unit {
  const target: ClusterLayoutTarget = {
    box,
    minHeight: opts.height,
    availHeight: opts.height,
    width: opts.width,
    baseFontSize: opts.baseFontSize,
    lineHeight: opts.lineHeight,
    singleLine: opts.singleLine,
    pageIndex: opts.pageIndex,
    bodyUniform: opts.bodyUniform ?? true,
  }
  return {
    request: box.textContent ?? "",
    kind: opts.refit ? "group" : "view",
    fill: () => {},
    refit: opts.refit,
    layoutTargets: [target],
  }
}

describe("measureOverflowingBoxes：扣除 paddingBottom 后按包络框判溢出", () => {
  it("测量瞬间清零 paddingBottom，随后原样恢复，不因 2px 白底延伸误判", () => {
    const box = makeBox({
      width: 200,
      height: 10,
      baseFontSize: 9.5,
      lineHeight: 1.1,
      paddingBottom: 2,
      text: "单行正文",
    })
    // 模拟真实内容高 13px（超过 10px 包络框 + 容差）；若按 clientHeight(12) + 2px 误算会漏掉或混乱
    // 专门让 contentHeight 随 paddingBottom 保持独立：clientHeight 会因 paddingBottom 变化，
    // 这里直接验证测量前后 paddingBottom 被完整恢复且溢出判据按包络框生效
    let seenPadDuringRead = ""
    Object.defineProperty(box, "clientHeight", {
      configurable: true,
      get: () => {
        seenPadDuringRead = box.style.paddingBottom
        return (
          (Number.parseFloat(box.style.height) || 0) + (Number.parseFloat(seenPadDuringRead) || 0)
        )
      },
    })
    Object.defineProperty(box, "scrollHeight", {
      configurable: true,
      get: () => 13,
    })

    const bad = measureOverflowingBoxes([box])
    expect(bad).toEqual([box])
    expect(seenPadDuringRead).toBe("0px")
    expect(box.style.paddingBottom).toBe("2px")
  })
})

describe("refitOverflowingUnits：强绑定溢出复核（绝不单压行高）", () => {
  it("实测溢出时锁定 lineHeight=1.4 不变，按 5% 细档位缩小字号直到不溢出", () => {
    const box = makeBox({
      width: 100,
      height: 25,
      baseFontSize: 10.5,
      lineHeight: 1.4,
      paddingBottom: 2,
      text: "一".repeat(18),
    })
    // 仅在字号 <= 10px (scale <= 0.95) 时真实内容能放进 25px
    installBoxMetrics(box, (b) => (Number.parseFloat(b.style.fontSize) > 10 ? 35 : 24))
    const unit = makeUnit(box, {
      pageIndex: 1,
      width: 100,
      height: 25,
      baseFontSize: 10.5,
      lineHeight: 1.4,
    })

    refitOverflowingUnits([unit], layoutInputOf)
    expect(currentBoxScale(box)).toBe(0.95)
    expect(box.style.lineHeight).toBe("1.4")
    expect(box.style.fontSize).toBe(`${10.5 * 0.95}px`)
    expect(box.style.paddingBottom).toBe("2px")
  })

  it("降到最低档仍溢出时发出告警且保持 lineHeight 绑定不变", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const box = makeBox({
      width: 100,
      height: 20,
      baseFontSize: 10.5,
      lineHeight: 1.4,
      text: "溢",
    })
    installBoxMetrics(box, () => 60)
    const unit = makeUnit(box, {
      pageIndex: 1,
      width: 100,
      height: 20,
      baseFontSize: 10.5,
      lineHeight: 1.4,
    })

    refitOverflowingUnits([unit], layoutInputOf)
    expect(currentBoxScale(box)).toBe(0.55)
    expect(box.style.lineHeight).toBe("1.4")
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})

describe("convergePageBodyScales：同帧 3B 页级多行正文统一收敛", () => {
  it("3 段正文 [1, 0.95, 1] → 全页收敛到 0.95 且保持 lineHeight=1.4", () => {
    const b1 = makeBox({
      width: 200,
      height: 40,
      baseFontSize: 10.5,
      lineHeight: 1.4,
      text: "甲".repeat(20),
      scale: 1,
    })
    const b2 = makeBox({
      width: 200,
      height: 40,
      baseFontSize: 10.5,
      lineHeight: 1.4,
      text: "乙".repeat(20),
      scale: 0.95,
    })
    const b3 = makeBox({
      width: 200,
      height: 40,
      baseFontSize: 10.5,
      lineHeight: 1.4,
      text: "丙".repeat(20),
      scale: 1,
    })
    const units = [
      makeUnit(b1, { pageIndex: 1, width: 200, height: 40, baseFontSize: 10.5, lineHeight: 1.4 }),
      makeUnit(b2, { pageIndex: 1, width: 200, height: 40, baseFontSize: 10.5, lineHeight: 1.4 }),
      makeUnit(b3, { pageIndex: 1, width: 200, height: 40, baseFontSize: 10.5, lineHeight: 1.4 }),
    ]
    const pageBodyScales = new Map<number, number>()
    convergePageBodyScales({ units, layoutInputOf, floorScale: 0.9, pageBodyScales })

    expect(pageBodyScales.get(1)).toBe(0.95)
    expect([b1, b2, b3].map(currentBoxScale)).toEqual([0.95, 0.95, 0.95])
    expect([b1, b2, b3].map((b) => b.style.lineHeight)).toEqual(["1.4", "1.4", "1.4"])
  })

  it("防连坐 3B：含极端怪段 0.75 时，健康段稳定统一在 0.95/1.0，不拖累全页", () => {
    const b1 = makeBox({
      width: 200,
      height: 40,
      baseFontSize: 10.5,
      lineHeight: 1.4,
      text: "甲".repeat(20),
      scale: 1,
    })
    const b2 = makeBox({
      width: 200,
      height: 40,
      baseFontSize: 10.5,
      lineHeight: 1.4,
      text: "乙".repeat(20),
      scale: 0.95,
    })
    const weird = makeBox({
      width: 200,
      height: 40,
      baseFontSize: 10.5,
      lineHeight: 1.4,
      text: "怪".repeat(20),
      scale: 0.75,
    })
    const units = [
      makeUnit(b1, { pageIndex: 1, width: 200, height: 40, baseFontSize: 10.5, lineHeight: 1.4 }),
      makeUnit(b2, { pageIndex: 1, width: 200, height: 40, baseFontSize: 10.5, lineHeight: 1.4 }),
      makeUnit(weird, {
        pageIndex: 1,
        width: 200,
        height: 40,
        baseFontSize: 10.5,
        lineHeight: 1.4,
      }),
    ]
    const pageBodyScales = new Map<number, number>()
    convergePageBodyScales({ units, layoutInputOf, floorScale: 0.9, pageBodyScales })

    expect(pageBodyScales.get(1)).toBe(0.95)
    expect(currentBoxScale(b1)).toBe(0.95)
    expect(currentBoxScale(b2)).toBe(0.95)
    expect(currentBoxScale(weird)).toBe(0.75)
  })

  it("同页单行正文（bodyUniform=false）不参与多行正文统一收敛", () => {
    const multi1 = makeBox({
      width: 200,
      height: 40,
      baseFontSize: 10.5,
      lineHeight: 1.4,
      text: "甲".repeat(20),
      scale: 1,
    })
    const multi2 = makeBox({
      width: 200,
      height: 40,
      baseFontSize: 10.5,
      lineHeight: 1.4,
      text: "乙".repeat(20),
      scale: 0.95,
    })
    const single = makeBox({
      width: 200,
      height: 10,
      baseFontSize: 9.5,
      lineHeight: 1.1,
      text: "短行",
      scale: 1,
    })
    const units = [
      makeUnit(multi1, {
        pageIndex: 1,
        width: 200,
        height: 40,
        baseFontSize: 10.5,
        lineHeight: 1.4,
      }),
      makeUnit(multi2, {
        pageIndex: 1,
        width: 200,
        height: 40,
        baseFontSize: 10.5,
        lineHeight: 1.4,
      }),
      makeUnit(single, {
        pageIndex: 1,
        width: 200,
        height: 10,
        baseFontSize: 9.5,
        lineHeight: 1.1,
        bodyUniform: false,
        singleLine: true,
      }),
    ]
    const pageBodyScales = new Map<number, number>()
    convergePageBodyScales({ units, layoutInputOf, floorScale: 0.9, pageBodyScales })

    expect(currentBoxScale(multi1)).toBe(0.95)
    expect(currentBoxScale(single)).toBe(1)
    expect(single.style.lineHeight).toBe("1.1")
  })

  it("单段重译/跨页补充时遵循 pageBodyScales 已锁定的统一档位，不覆写整页档位", () => {
    const pageBodyScales = new Map<number, number>([[2, 0.95]])
    const retranslated = makeBox({
      width: 200,
      height: 40,
      baseFontSize: 10.5,
      lineHeight: 1.4,
      text: "重译段落",
      scale: 1,
    })
    const unit = makeUnit(retranslated, {
      pageIndex: 2,
      width: 200,
      height: 40,
      baseFontSize: 10.5,
      lineHeight: 1.4,
    })
    convergePageBodyScales({
      units: [unit],
      layoutInputOf,
      floorScale: 0.9,
      pageBodyScales,
    })
    expect(currentBoxScale(retranslated)).toBe(0.95)
    expect(pageBodyScales.get(2)).toBe(0.95)
  })

  it("跨页合并组包含第 1 页与第 2 页：不提前抢锁第 2 页，第 1 页已锁 0.95 时会整组 refit 到 0.95", () => {
    const pageBodyScales = new Map<number, number>([[1, 0.95]])
    const p1Box = makeBox({
      width: 200,
      height: 40,
      baseFontSize: 10.5,
      lineHeight: 1.4,
      text: "前段",
      scale: 1,
    })
    const p2Box = makeBox({
      width: 200,
      height: 40,
      baseFontSize: 10.5,
      lineHeight: 1.4,
      text: "后段",
      scale: 1,
    })
    const refitSpy = vi.fn<(scale: number) => boolean>((scale: number) => {
      p1Box.style.fontSize = `${10.5 * scale}px`
      p2Box.style.fontSize = `${10.5 * scale}px`
      return true
    })
    const groupUnit: Unit = {
      request: "full",
      kind: "group",
      fill: () => {},
      refit: refitSpy,
      layoutTargets: [
        {
          box: p1Box,
          minHeight: 40,
          availHeight: 40,
          width: 200,
          baseFontSize: 10.5,
          lineHeight: 1.4,
          pageIndex: 1,
          bodyUniform: true,
        },
        {
          box: p2Box,
          minHeight: 40,
          availHeight: 40,
          width: 200,
          baseFontSize: 10.5,
          lineHeight: 1.4,
          pageIndex: 2,
          bodyUniform: true,
        },
      ],
    }

    convergePageBodyScales({
      units: [groupUnit],
      layoutInputOf,
      floorScale: 0.9,
      pageBodyScales,
    })

    expect(refitSpy).toHaveBeenCalledWith(0.95)
    expect(currentBoxScale(p1Box)).toBe(0.95)
    expect(currentBoxScale(p2Box)).toBe(0.95)
    // 不应因为仅有 1 个跨页组 part 就抢先锁死第 2 页
    expect(pageBodyScales.has(2)).toBe(false)
  })

  it("同页混排主正文（10.5px）与小字号参考文献（8.4px）时，参考文献缩档不连坐主正文", () => {
    const b1 = makeBox({
      width: 220,
      height: 60,
      baseFontSize: 10.5,
      lineHeight: 1.4,
      text: "主正文第一段，内容较长，用于测试主正文层级。",
      scale: 1,
    })
    const b2 = makeBox({
      width: 220,
      height: 60,
      baseFontSize: 10.5,
      lineHeight: 1.4,
      text: "主正文第二段，内容较长，应保持 1.0 档位。",
      scale: 1,
    })
    const r1 = makeBox({
      width: 220,
      height: 30,
      baseFontSize: 8.4,
      lineHeight: 1.4,
      text: "参考文献1",
      scale: 0.9,
    })
    const r2 = makeBox({
      width: 220,
      height: 30,
      baseFontSize: 8.4,
      lineHeight: 1.4,
      text: "参考文献2",
      scale: 1,
    })
    const units: Unit[] = [
      {
        request: "full",
        kind: "view",
        fill: () => {},
        layoutTargets: [
          {
            box: b1,
            minHeight: 60,
            availHeight: 60,
            width: 220,
            baseFontSize: 10.5,
            lineHeight: 1.4,
            pageIndex: 16,
            bodyUniform: true,
          },
          {
            box: b2,
            minHeight: 60,
            availHeight: 60,
            width: 220,
            baseFontSize: 10.5,
            lineHeight: 1.4,
            pageIndex: 16,
            bodyUniform: true,
          },
          {
            box: r1,
            minHeight: 30,
            availHeight: 30,
            width: 220,
            baseFontSize: 8.4,
            lineHeight: 1.4,
            pageIndex: 16,
            bodyUniform: true,
          },
          {
            box: r2,
            minHeight: 30,
            availHeight: 30,
            width: 220,
            baseFontSize: 8.4,
            lineHeight: 1.4,
            pageIndex: 16,
            bodyUniform: true,
          },
        ],
      },
    ]

    const pageBodyScales = new Map<number, number>()
    convergePageBodyScales({ units, layoutInputOf, floorScale: 0.9, pageBodyScales })

    expect(currentBoxScale(b1)).toBe(1)
    expect(currentBoxScale(b2)).toBe(1)
    expect(currentBoxScale(r1)).toBe(0.9)
    expect(currentBoxScale(r2)).toBe(0.9)
    expect(pageBodyScales.get(16)).toBe(1)
  })
})
