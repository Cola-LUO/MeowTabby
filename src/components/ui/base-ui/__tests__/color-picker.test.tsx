// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ColorPicker, ColorPickerPopover } from "../color-picker"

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

function typeChannel(input: HTMLElement, text: string) {
  act(() => input.focus())
  fireEvent.change(input, { target: { value: text } })
}

function pressKey(element: HTMLElement, key: string, init: KeyboardEventInit = {}) {
  act(() => {
    fireEvent.keyDown(element, { key, ...init })
  })
}

function channel(name: string) {
  return screen.getByRole<HTMLInputElement>("textbox", { name })
}

describe("ColorPicker", () => {
  describe("hex field", () => {
    it("commits the typed colour on Enter", () => {
      const onValueChange = vi.fn<(value: string) => void>()
      render(<ColorPicker defaultValue="#6B97FF" hideEyedropper onValueChange={onValueChange} />)

      typeChannel(channel("Hex value"), "FF0000")
      pressKey(channel("Hex value"), "Enter")

      expect(onValueChange).toHaveBeenLastCalledWith("#ff0000", expect.anything())
      expect(channel("Hex value").value).toBe("FF0000")
    })

    it("puts the last colour back on Escape", () => {
      const onValueChange = vi.fn<(value: string) => void>()
      render(<ColorPicker defaultValue="#6B97FF" hideEyedropper onValueChange={onValueChange} />)

      typeChannel(channel("Hex value"), "FF0000")
      pressKey(channel("Hex value"), "Escape")

      expect(onValueChange).not.toHaveBeenCalled()
      expect(channel("Hex value").value).toBe("6B97FF")
    })
  })

  describe("numeric channels", () => {
    it("commit the typed number on Enter", () => {
      const onValueChange = vi.fn<(value: string) => void>()
      render(<ColorPicker defaultValue="#6B97FF" hideEyedropper onValueChange={onValueChange} />)

      typeChannel(channel("Alpha"), "40")
      pressKey(channel("Alpha"), "Enter")

      expect(onValueChange).toHaveBeenLastCalledWith("#6b97ff66", expect.anything())
      expect(channel("Alpha").value).toBe("40%")
    })

    it("put the last value back on Escape", () => {
      const onValueChange = vi.fn<(value: string) => void>()
      render(<ColorPicker defaultValue="#6B97FF" hideEyedropper onValueChange={onValueChange} />)

      typeChannel(channel("Alpha"), "40")
      pressKey(channel("Alpha"), "Escape")

      expect(onValueChange).not.toHaveBeenCalled()
      expect(channel("Alpha").value).toBe("100%")
    })
  })

  describe("controlled value", () => {
    function Controlled() {
      const [value, setValue] = useState("#ff0000")
      return (
        <>
          <button type="button" onClick={() => setValue("#00ff00")}>
            green
          </button>
          <button type="button" onClick={() => setValue("#0000ff")}>
            blue
          </button>
          <ColorPicker value={value} onValueChange={setValue} hideEyedropper />
        </>
      )
    }

    it("applies an outside change back to a value the picker emitted", () => {
      render(<Controlled />)

      typeChannel(channel("Hex value"), "0000FF")
      pressKey(channel("Hex value"), "Enter")
      fireEvent.click(screen.getByRole("button", { name: "green" }))
      expect(channel("Hex value").value).toBe("00FF00")

      // An undo: the parent restores the exact string the picker emitted earlier.
      fireEvent.click(screen.getByRole("button", { name: "blue" }))
      expect(channel("Hex value").value).toBe("0000FF")
    })
  })

  describe("OKLCH hue", () => {
    // Black has no hue, so the typed one can only live in the sticky state.
    function renderBlackWithStatedHue() {
      render(<ColorPicker defaultValue="#000000" defaultFormat="oklch" hideEyedropper />)
      typeChannel(channel("Hue"), "200")
      pressKey(channel("Hue"), "Enter")
      expect(channel("Hue").value).toBe("200")
    }

    it("follows the colour once the square moves it", () => {
      renderBlackWithStatedHue()

      // Up to HSV (0, 50%, 50%): a dark red, whose OKLCH hue is about 22°.
      const square = screen.getByRole("application", { name: "Saturation and brightness" })
      for (let i = 0; i < 5; i++) {
        pressKey(square, "ArrowUp", { shiftKey: true })
        pressKey(square, "ArrowRight", { shiftKey: true })
      }

      expect(Number(channel("Hue").value)).toBeLessThan(40)
    })

    it("keeps the stated hue across alpha edits", () => {
      renderBlackWithStatedHue()

      typeChannel(channel("Alpha"), "50")
      pressKey(channel("Alpha"), "Enter")

      expect(channel("Hue").value).toBe("200")
    })
  })

  describe("popover trigger", () => {
    it("names a swatch-only trigger after its color", () => {
      render(<ColorPickerPopover value="#6B97FF" triggerShowValue={false} />)

      const trigger = screen.getByRole("button", { name: "Color 6B97FF" })
      expect(trigger).toBeInTheDocument()
      expect(trigger).toHaveClass("aspect-square", "justify-center", "px-0")
    })

    it("lets the printed value name the trigger otherwise", () => {
      render(<ColorPickerPopover value="#6B97FF" />)

      expect(screen.getByRole("button", { name: "6B97FF" })).not.toHaveAttribute("aria-label")
    })
  })
})
