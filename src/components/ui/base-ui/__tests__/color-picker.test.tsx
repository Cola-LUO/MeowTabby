// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ColorPicker } from "../color-picker"

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("字幕配色器交互", () => {
  it.each(["pointerCancel", "lostPointerCapture"] as const)(
    "%s结束色块拖动，后续移动不再改色",
    (event) => {
      const onChange = vi.fn<(...args: any[]) => any>()
      render(<ColorPicker defaultValue="#ff0000" onValueChange={onChange} />)
      const square = screen.getByRole("application", { name: "Saturation and brightness" })
      square.setPointerCapture = vi.fn<(...args: any[]) => any>()
      vi.spyOn(square, "getBoundingClientRect").mockReturnValue({
        left: 0,
        top: 0,
        width: 100,
        height: 100,
      } as DOMRect)
      fireEvent.pointerDown(square, {
        pointerId: 1,
        pointerType: "mouse",
        button: 0,
        clientX: 20,
        clientY: 30,
      })
      expect(onChange).toHaveBeenCalled()
      onChange.mockClear()
      fireEvent[event](square, { pointerId: 1 })
      fireEvent.pointerMove(square, { pointerId: 1, clientX: 60, clientY: 60 })
      expect(onChange).not.toHaveBeenCalled()
    },
  )
  it("颜色文本按Escape取消，不在失焦时提交旧草稿", () => {
    const onChange = vi.fn<(...args: any[]) => any>()
    render(<ColorPicker defaultValue="#ff0000" onValueChange={onChange} />)
    const input = screen.getByRole("textbox", { name: "Hex value" })
    act(() => input.focus())
    fireEvent.change(input, { target: { value: "00FF00" } })
    fireEvent.keyDown(input, { key: "Escape" })
    expect(onChange).not.toHaveBeenCalled()
    expect(input).toHaveValue("FF0000")
  })
})
