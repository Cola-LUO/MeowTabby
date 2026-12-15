import type { ClusterLayoutTarget, Unit } from "./trans-units"
import { applyClusterLayout } from "./apply-cluster-layout"
import { solveClusterLayout, type ClusterLayoutInput } from "./cluster-layout"
import { SCALE_STEPS } from "./fit-text"
import { resolvePageBodyScale } from "./page-typography"
import { LINE_HEIGHT, halfLeading } from "./text-metrics"

export interface ConvergePageBodyScalesInput {
  units: readonly Unit[]
  layoutInputOf: (t: ClusterLayoutTarget, startScale?: number) => ClusterLayoutInput
  floorScale: number
  pageBodyScales: Map<number, number>
}

function unitBoxes(u: Unit): HTMLElement[] {
  return u.groupBoxes ? u.groupBoxes.map((b) => b.box) : u.layoutTargets.map((t) => t.box)
}

function boxHalfLeading(box: HTMLElement): number {
  const fs = Number.parseFloat(box.style.fontSize)
  const lh = Number.parseFloat(box.style.lineHeight) || LINE_HEIGHT
  return Number.isFinite(fs) && fs > 0 ? halfLeading(fs, lh) : 0
}

/** 盒的当前档位：DOM 实际字号 ÷ 建盒基准字号（两者分别由 applyClusterLayout / renderBlocks 写入）。 */
export function currentBoxScale(box: HTMLElement): number {
  const base = Number.parseFloat(box.dataset.baseFontSize ?? "")
  const fs = Number.parseFloat(box.style.fontSize)
  return Number.isFinite(base) && base > 0 && Number.isFinite(fs) ? fs / base : 1
}

/** 实测溢出（临时清零 paddingBottom 后按包络框高测，允许末行下方半行距 + 2px 取整容差）。 */
export function measureOverflowingBoxes(boxes: readonly HTMLElement[]): HTMLElement[] {
  const savedPads: Array<[HTMLElement, string]> = []
  const seen = new Set<HTMLElement>()
  for (const b of boxes) {
    if (seen.has(b)) continue
    seen.add(b)
    const pad = b.style.paddingBottom
    if (pad && pad !== "0px" && pad !== "0") {
      savedPads.push([b, pad])
      b.style.paddingBottom = "0px"
    }
  }
  try {
    return boxes.filter((b) => b.scrollHeight > b.clientHeight + boxHalfLeading(b) + 2)
  } finally {
    for (const [b, pad] of savedPads) b.style.paddingBottom = pad
  }
}

function applyScaleToTarget(
  t: ClusterLayoutTarget,
  scale: number,
  layoutInputOf: (t: ClusterLayoutTarget, startScale?: number) => ClusterLayoutInput,
): void {
  applyClusterLayout(t.box, solveClusterLayout({ ...layoutInputOf(t, scale), scales: [scale] }))
}

/** 强绑定实测溢出复核：绝不单独压行高，沿 5% 细档位同步缩小字号与像素行距。 */
export function refitOverflowingUnits(
  units: readonly Unit[],
  layoutInputOf: (t: ClusterLayoutTarget, startScale?: number) => ClusterLayoutInput,
): void {
  for (const u of units) {
    let bad = measureOverflowingBoxes(unitBoxes(u))
    if (bad.length === 0) continue

    if (u.refit) {
      const curScale = Math.min(...u.layoutTargets.map((t) => currentBoxScale(t.box)), 1)
      for (const scale of SCALE_STEPS) {
        if (scale >= curScale - 1e-6) continue
        u.refit(scale)
        for (const t of u.layoutTargets) applyScaleToTarget(t, scale, layoutInputOf)
        bad = measureOverflowingBoxes(unitBoxes(u))
        if (bad.length === 0) break
      }
    } else {
      for (const box of bad) {
        const target = u.layoutTargets.find((x) => x.box === box)
        if (!target) continue
        const curScale = currentBoxScale(box)
        for (const scale of SCALE_STEPS) {
          if (scale >= curScale - 1e-6) continue
          applyScaleToTarget(target, scale, layoutInputOf)
          if (measureOverflowingBoxes([box]).length === 0) break
        }
      }
      bad = measureOverflowingBoxes(unitBoxes(u))
    }

    if (bad.length > 0) {
      console.warn(
        "[render] 降字号到下限仍有盒内容溢出（超出框的内容已裁切）：" +
          `可用高 ${Math.round(u.layoutTargets[0]?.availHeight ?? 0)}px，${bad.length} 个白盒`,
      )
    }
  }
}

interface BodyScaleTier {
  anchor: number
  totalChars: number
  hasStandalone: boolean
  targets: ClusterLayoutTarget[]
}

function targetBaseFontSize(t: ClusterLayoutTarget): number {
  const base = Number.parseFloat(t.box.dataset.baseFontSize ?? "")
  return Number.isFinite(base) && base > 0 ? base : 0
}

function sameFontTier(a: number, b: number): boolean {
  if (a <= 0 || b <= 0) return a <= 0 && b <= 0
  return Math.abs(a - b) <= Math.max(a, b) * 0.15
}

/** 同帧 3B 页级多行正文统一收敛：按相近起算字号（±15%）分层收敛，避免小字号文献/脚注连坐主正文；低于地板档的极端怪段独立保留。 */
export function convergePageBodyScales(input: ConvergePageBodyScalesInput): void {
  const { units, layoutInputOf, floorScale, pageBodyScales } = input
  const tiersByPage = new Map<number, BodyScaleTier[]>()

  for (const u of units) {
    for (const t of u.layoutTargets) {
      if (!t.bodyUniform || t.pageIndex === undefined) continue
      const text = (t.box.textContent ?? "").trim()
      if (text === "") continue

      const base = targetBaseFontSize(t)
      let tiers = tiersByPage.get(t.pageIndex)
      if (!tiers) {
        tiers = []
        tiersByPage.set(t.pageIndex, tiers)
      }

      let tier = tiers.find((item) => sameFontTier(item.anchor, base))
      if (!tier) {
        tier = { anchor: base, totalChars: 0, hasStandalone: false, targets: [] }
        tiers.push(tier)
      }
      tier.targets.push(t)
      tier.totalChars += text.length
      if (!u.refit) tier.hasStandalone = true
    }
  }

  const targetScale = new Map<ClusterLayoutTarget, number>()
  for (const [pageIndex, tiers] of tiersByPage) {
    if (tiers.length === 0) continue
    const primary = tiers.reduce((best, cur) => {
      if (cur.totalChars !== best.totalChars) return cur.totalChars > best.totalChars ? cur : best
      return cur.anchor > best.anchor ? cur : best
    })

    for (const tier of tiers) {
      let unified: number | undefined
      if (tier === primary && pageBodyScales.has(pageIndex)) {
        unified = pageBodyScales.get(pageIndex)
      } else if (tier.hasStandalone || tier.targets.length >= 2) {
        unified = resolvePageBodyScale(
          tier.targets.map((t) => currentBoxScale(t.box)),
          floorScale,
        )
        if (tier === primary && unified !== undefined) pageBodyScales.set(pageIndex, unified)
      }
      if (unified === undefined) continue
      for (const t of tier.targets) targetScale.set(t, unified)
    }
  }

  const refitGroups: Unit[] = []
  for (const u of units) {
    if (!u.refit) {
      for (const t of u.layoutTargets) {
        const unified = targetScale.get(t)
        if (unified === undefined) continue
        if (currentBoxScale(t.box) > unified + 1e-6) {
          applyScaleToTarget(t, unified, layoutInputOf)
        }
      }
      continue
    }

    if (u.layoutTargets.length === 0 || !u.layoutTargets.every((t) => t.bodyUniform)) continue
    const lockedScales = u.layoutTargets
      .map((t) => targetScale.get(t))
      .filter((s): s is number => s !== undefined)
    if (lockedScales.length === 0) continue

    const groupTarget = Math.min(...lockedScales)
    const curScale = Math.min(...u.layoutTargets.map((t) => currentBoxScale(t.box)))
    if (curScale > groupTarget + 1e-6) {
      u.refit(groupTarget)
      for (const t of u.layoutTargets) applyScaleToTarget(t, groupTarget, layoutInputOf)
      refitGroups.push(u)
    }
  }

  if (refitGroups.length > 0) refitOverflowingUnits(refitGroups, layoutInputOf)
}
