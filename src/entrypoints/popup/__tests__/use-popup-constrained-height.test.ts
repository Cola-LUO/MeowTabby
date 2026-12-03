import { describe, expect, it } from "vitest"
import { resolveConstrainedPopupHeight } from "../use-popup-constrained-height"

describe("resolveConstrainedPopupHeight", () => {
  it("ignores initial tiny auto-resize frame", () => {
    expect(
      resolveConstrainedPopupHeight({
        currentLockedHeight: null,
        viewportHeight: 25,
        documentScrollHeight: 500,
        naturalContentHeight: 500,
      }),
    ).toBeNull()
  })

  it("stays null when content fits naturally", () => {
    expect(
      resolveConstrainedPopupHeight({
        currentLockedHeight: null,
        viewportHeight: 500,
        documentScrollHeight: 500,
        naturalContentHeight: 500,
      }),
    ).toBeNull()
  })

  it("locks to floored viewport height when clamped", () => {
    expect(
      resolveConstrainedPopupHeight({
        currentLockedHeight: null,
        viewportHeight: 400,
        documentScrollHeight: 500,
        naturalContentHeight: 500,
      }),
    ).toBe(400)

    expect(
      resolveConstrainedPopupHeight({
        currentLockedHeight: null,
        viewportHeight: 545.45,
        documentScrollHeight: 600,
        naturalContentHeight: 600,
      }),
    ).toBe(545)
  })

  it("does not lock on 1px rounding tolerance", () => {
    expect(
      resolveConstrainedPopupHeight({
        currentLockedHeight: null,
        viewportHeight: 545.45,
        documentScrollHeight: 546,
        naturalContentHeight: 546,
      }),
    ).toBeNull()
  })

  it("remains stably locked when width change triggers resize at same height", () => {
    expect(
      resolveConstrainedPopupHeight({
        currentLockedHeight: 400,
        viewportHeight: 400,
        documentScrollHeight: 400,
        naturalContentHeight: 500,
      }),
    ).toBe(400)
  })

  it("unlocks to null when content shrinks to fit", () => {
    expect(
      resolveConstrainedPopupHeight({
        currentLockedHeight: 400,
        viewportHeight: 400,
        documentScrollHeight: 400,
        naturalContentHeight: 380,
      }),
    ).toBeNull()
  })

  it("tightens immediately when viewport shrinks", () => {
    expect(
      resolveConstrainedPopupHeight({
        currentLockedHeight: 400,
        viewportHeight: 320,
        documentScrollHeight: 400,
        naturalContentHeight: 500,
      }),
    ).toBe(320)
  })

  it("unlocks when viewport expands", () => {
    expect(
      resolveConstrainedPopupHeight({
        currentLockedHeight: 400,
        viewportHeight: 500,
        documentScrollHeight: 400,
        naturalContentHeight: 500,
      }),
    ).toBeNull()
  })
})
