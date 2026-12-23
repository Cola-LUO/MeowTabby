// @vitest-environment jsdom
import type { PrimitiveAtom } from "jotai"
import { fireEvent, render, screen } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  usageStatisticsAvailableAtom,
  usageStatisticsBusyAtom,
  usageStatisticsConsentAtom,
} from "@/utils/atoms/analytics"
import { UsageStatisticsPrompt } from "../usage-statistics-prompt"

const setConsentSpy = vi.hoisted(() => vi.fn<(enabled: boolean) => void>())

vi.mock("@/utils/i18n", () => ({
  i18n: {
    t: (key: string) =>
      key === "options.preference.userExperience.analytics.notice"
        ? "notice<strong>emphasis</strong>"
        : key,
  },
}))

vi.mock("@/utils/atoms/analytics", async () => {
  const { atom: createAtom } = await import("jotai")
  const consentValueAtom = createAtom<boolean | null>(null)
  return {
    usageStatisticsAvailableAtom: createAtom(true),
    usageStatisticsBusyAtom: createAtom(false),
    usageStatisticsConsentAtom: createAtom(
      (get) => get(consentValueAtom),
      (_get, set, enabled: boolean) => {
        setConsentSpy(enabled)
        set(consentValueAtom, enabled)
      },
    ),
  }
})

const mockAvailableAtom = usageStatisticsAvailableAtom as unknown as PrimitiveAtom<boolean>

function renderPrompt(options?: { available?: boolean; busy?: boolean; consent?: boolean | null }) {
  const store = createStore()
  store.set(mockAvailableAtom, options?.available ?? true)
  store.set(usageStatisticsBusyAtom, options?.busy ?? false)
  if (options?.consent !== undefined && options.consent !== null) {
    void store.set(usageStatisticsConsentAtom, options.consent)
    setConsentSpy.mockClear()
  }

  return render(
    <Provider store={store}>
      <div>
        <div data-testid="outside">outside</div>
        <UsageStatisticsPrompt />
      </div>
    </Provider>,
  )
}

beforeEach(() => {
  setConsentSpy.mockClear()
})

describe("UsageStatisticsPrompt", () => {
  it("点击弹窗外空白处时视为同意并关闭弹窗", () => {
    renderPrompt()

    fireEvent.pointerDown(screen.getByTestId("outside"), { button: 0 })

    expect(setConsentSpy).toHaveBeenCalledTimes(1)
    expect(setConsentSpy).toHaveBeenCalledWith(true)
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("右键点击弹窗外区域不触发同意也不关闭弹窗", () => {
    renderPrompt()

    fireEvent.pointerDown(screen.getByTestId("outside"), { button: 2 })

    expect(setConsentSpy).not.toHaveBeenCalled()
    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })

  it("点击弹窗内部文本不触发 consent，点击「暂不开启」只触发 false", () => {
    renderPrompt()

    fireEvent.pointerDown(screen.getByText("notice"), { button: 0 })
    expect(setConsentSpy).not.toHaveBeenCalled()

    const declineButton = screen.getByRole("button", {
      name: "options.preference.userExperience.analytics.decline",
    })
    fireEvent.pointerDown(declineButton, { button: 0 })
    fireEvent.click(declineButton)

    expect(setConsentSpy).toHaveBeenCalledTimes(1)
    expect(setConsentSpy).toHaveBeenCalledWith(false)
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("点击「同意并开启」触发 true 并关闭弹窗", () => {
    renderPrompt()

    const acceptButton = screen.getByRole("button", {
      name: "options.preference.userExperience.analytics.accept",
    })
    fireEvent.pointerDown(acceptButton, { button: 0 })
    fireEvent.click(acceptButton)

    expect(setConsentSpy).toHaveBeenCalledTimes(1)
    expect(setConsentSpy).toHaveBeenCalledWith(true)
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("保持 Escape 仅在焦点位于弹窗内时触发 false", () => {
    renderPrompt()

    const outside = screen.getByTestId("outside")
    fireEvent.keyDown(outside, { key: "Escape" })
    expect(setConsentSpy).not.toHaveBeenCalled()
    expect(screen.getByRole("dialog")).toBeInTheDocument()

    const declineButton = screen.getByRole("button", {
      name: "options.preference.userExperience.analytics.decline",
    })
    declineButton.focus()
    fireEvent.keyDown(declineButton, { key: "Escape" })

    expect(setConsentSpy).toHaveBeenCalledTimes(1)
    expect(setConsentSpy).toHaveBeenCalledWith(false)
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("busy 为 true 时点击弹窗外不触发 consent", () => {
    renderPrompt({ busy: true })

    fireEvent.pointerDown(screen.getByTestId("outside"), { button: 0 })

    expect(setConsentSpy).not.toHaveBeenCalled()
    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })

  it("不可用或已有 consent 时不渲染弹窗且点击外部不触发 consent", () => {
    const unavailable = renderPrompt({ available: false })
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    fireEvent.pointerDown(screen.getByTestId("outside"), { button: 0 })
    expect(setConsentSpy).not.toHaveBeenCalled()
    unavailable.unmount()

    renderPrompt({ consent: false })
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    fireEvent.pointerDown(screen.getByTestId("outside"), { button: 0 })
    expect(setConsentSpy).not.toHaveBeenCalled()
  })
})
