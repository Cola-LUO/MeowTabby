// @vitest-environment jsdom
import type { ReactNode } from "react"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { analyticsEnabledAtom } from "@/utils/atoms/analytics"
import { FeatureAnalyticsItem } from "../feature-analytics"

type WatchCallback = (newValue: unknown) => void

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const mockToastAdd = vi.hoisted(() => vi.fn<(options: { type: string; title: string }) => void>())

const mockStorage = vi.hoisted(() => {
  const data = new Map<string, unknown>()
  const watchers = new Map<string, Set<WatchCallback>>()
  const state = {
    setItemError: null as Error | null,
  }
  return {
    data,
    watchers,
    state,
    getItem: vi.fn<(key: string) => Promise<unknown>>(),
    setItem: vi.fn<(key: string, value: unknown) => Promise<void>>(),
    watch: vi.fn<(key: string, cb: WatchCallback) => () => void>((key, cb) => {
      let listeners = watchers.get(key)
      if (!listeners) {
        listeners = new Set()
        watchers.set(key, listeners)
      }
      listeners.add(cb)
      return () => {
        listeners.delete(cb)
      }
    }),
  }
})

function resetStorageMocks() {
  mockStorage.getItem.mockReset()
  mockStorage.getItem.mockImplementation(async (key) => mockStorage.data.get(key) ?? null)
  mockStorage.setItem.mockReset()
  mockStorage.setItem.mockImplementation(async (key, value) => {
    if (mockStorage.state.setItemError) {
      throw mockStorage.state.setItemError
    }
    mockStorage.data.set(key, value)
    for (const cb of mockStorage.watchers.get(key) ?? []) {
      cb(value)
    }
  })
  mockStorage.watch.mockClear()
}

vi.mock("#imports", () => ({
  storage: {
    getItem: mockStorage.getItem,
    setItem: mockStorage.setItem,
    watch: mockStorage.watch,
  },
}))

vi.mock("wxt/utils/storage", () => ({
  storage: {
    getItem: mockStorage.getItem,
    setItem: mockStorage.setItem,
    watch: mockStorage.watch,
  },
}))

vi.mock("@/components/ui/base-ui/toast", () => ({
  toastManager: {
    add: mockToastAdd,
  },
}))

vi.mock("@/utils/constants/analytics", () => ({
  ANALYTICS_ENABLED_STORAGE_KEY: "analyticsEnabled",
  DEFAULT_ANALYTICS_ENABLED: true,
}))

vi.mock("@/utils/i18n", () => ({
  i18n: { t: (key: string) => key },
}))

vi.mock("@/components/help-tooltip", () => ({
  HelpTooltip: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))

const SWITCH_NAME = "options.preference.userExperience.featureAnalytics.title"
const SAVE_FAILED_TITLE = "options.preference.userExperience.analytics.saveFailed"

function renderFeatureAnalytics() {
  const store = createStore()
  const view = render(
    <Provider store={store}>
      <FeatureAnalyticsItem />
    </Provider>,
  )
  return { store, ...view }
}

describe("FeatureAnalyticsItem", () => {
  beforeEach(() => {
    mockStorage.data.clear()
    mockStorage.watchers.clear()
    mockStorage.state.setItemError = null
    mockToastAdd.mockClear()
    resetStorageMocks()
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    })
  })

  it("首次读取完成前处于禁用未开启态，避免闪跳到默认值", async () => {
    const initialRead = createDeferred<unknown>()
    mockStorage.getItem.mockImplementationOnce(() => initialRead.promise)

    renderFeatureAnalytics()

    const toggle = screen.getByRole("switch", { name: SWITCH_NAME })
    expect(toggle).toHaveAttribute("aria-checked", "false")
    expect(toggle).toHaveAttribute("aria-disabled", "true")
    expect(toggle).toHaveAttribute("data-disabled", "")

    fireEvent.click(toggle)
    expect(mockStorage.setItem).not.toHaveBeenCalled()

    await act(async () => {
      initialRead.resolve(false)
      await initialRead.promise
    })

    await waitFor(() => {
      expect(toggle).not.toHaveAttribute("aria-disabled", "true")
      expect(toggle).toHaveAttribute("aria-checked", "false")
    })
  })

  it("local:analyticsEnabled 未设置时默认开启", async () => {
    renderFeatureAnalytics()

    const toggle = screen.getByRole("switch", { name: SWITCH_NAME })
    await waitFor(() => {
      expect(toggle).not.toHaveAttribute("aria-disabled", "true")
      expect(toggle).toHaveAttribute("aria-checked", "true")
    })
  })

  it("点击开关可写入 false 并再次切回 true", async () => {
    renderFeatureAnalytics()

    const toggle = screen.getByRole("switch", { name: SWITCH_NAME })
    await waitFor(() => {
      expect(toggle).not.toHaveAttribute("aria-disabled", "true")
      expect(toggle).toHaveAttribute("aria-checked", "true")
    })

    fireEvent.click(toggle)
    await waitFor(() => {
      expect(mockStorage.setItem).toHaveBeenCalledWith("local:analyticsEnabled", false)
      expect(toggle).toHaveAttribute("aria-checked", "false")
    })

    fireEvent.click(toggle)
    await waitFor(() => {
      expect(mockStorage.setItem).toHaveBeenCalledWith("local:analyticsEnabled", true)
      expect(toggle).toHaveAttribute("aria-checked", "true")
    })
  })

  it("初始存储为 false 时开关为关闭状态", async () => {
    mockStorage.data.set("local:analyticsEnabled", false)
    renderFeatureAnalytics()

    const toggle = screen.getByRole("switch", { name: SWITCH_NAME })
    await waitFor(() => {
      expect(toggle).not.toHaveAttribute("aria-disabled", "true")
      expect(toggle).toHaveAttribute("aria-checked", "false")
    })
  })

  it("首次读取失败时回退到默认值并解除禁用", async () => {
    mockStorage.getItem.mockRejectedValueOnce(new Error("read failed"))
    renderFeatureAnalytics()

    const toggle = screen.getByRole("switch", { name: SWITCH_NAME })
    await waitFor(() => {
      expect(toggle).not.toHaveAttribute("aria-disabled", "true")
      expect(toggle).toHaveAttribute("aria-checked", "true")
    })
  })

  it("onMount 慢读取返回时不会覆盖先发生的 storage.watch 更新", async () => {
    const initialRead = createDeferred<unknown>()
    mockStorage.getItem.mockImplementationOnce(() => initialRead.promise)

    renderFeatureAnalytics()

    const toggle = screen.getByRole("switch", { name: SWITCH_NAME })
    const watchers = mockStorage.watchers.get("local:analyticsEnabled")
    expect(watchers?.size).toBe(1)

    act(() => {
      for (const cb of watchers ?? []) {
        cb(false)
      }
    })

    await waitFor(() => {
      expect(toggle).not.toHaveAttribute("aria-disabled", "true")
      expect(toggle).toHaveAttribute("aria-checked", "false")
    })

    await act(async () => {
      initialRead.resolve(true)
      await initialRead.promise
    })

    expect(toggle).toHaveAttribute("aria-checked", "false")
  })

  it("onMount 慢读取返回时不会覆盖先发生的用户写入", async () => {
    const initialRead = createDeferred<unknown>()
    mockStorage.getItem.mockImplementationOnce(() => initialRead.promise)

    const { store } = renderFeatureAnalytics()
    const toggle = screen.getByRole("switch", { name: SWITCH_NAME })

    await act(async () => {
      await store.set(analyticsEnabledAtom, false)
    })

    await waitFor(() => {
      expect(toggle).not.toHaveAttribute("aria-disabled", "true")
      expect(toggle).toHaveAttribute("aria-checked", "false")
    })

    await act(async () => {
      initialRead.resolve(true)
      await initialRead.promise
    })

    expect(toggle).toHaveAttribute("aria-checked", "false")
  })

  it("visibilitychange 慢读取返回时不会覆盖用户切换操作", async () => {
    renderFeatureAnalytics()

    const toggle = screen.getByRole("switch", { name: SWITCH_NAME })
    await waitFor(() => {
      expect(toggle).not.toHaveAttribute("aria-disabled", "true")
      expect(toggle).toHaveAttribute("aria-checked", "true")
    })

    const visibilityRead = createDeferred<unknown>()
    mockStorage.getItem.mockImplementationOnce(() => visibilityRead.promise)

    act(() => {
      document.dispatchEvent(new Event("visibilitychange"))
    })

    fireEvent.click(toggle)
    await waitFor(() => {
      expect(mockStorage.setItem).toHaveBeenCalledWith("local:analyticsEnabled", false)
      expect(toggle).toHaveAttribute("aria-checked", "false")
    })

    await act(async () => {
      visibilityRead.resolve(true)
      await visibilityRead.promise
    })

    expect(toggle).toHaveAttribute("aria-checked", "false")
  })

  it("卸载时清理 storage.watch 与 visibilitychange 监听器", async () => {
    const { unmount } = renderFeatureAnalytics()

    const toggle = screen.getByRole("switch", { name: SWITCH_NAME })
    await waitFor(() => {
      expect(toggle).not.toHaveAttribute("aria-disabled", "true")
    })

    expect(mockStorage.watchers.get("local:analyticsEnabled")?.size).toBe(1)

    unmount()
    expect(mockStorage.watchers.get("local:analyticsEnabled")?.size ?? 0).toBe(0)

    mockStorage.getItem.mockClear()
    document.dispatchEvent(new Event("visibilitychange"))
    expect(mockStorage.getItem).not.toHaveBeenCalled()
  })

  it("storage.setItem 失败时回滚开关状态并弹出错误 toast", async () => {
    renderFeatureAnalytics()

    const toggle = screen.getByRole("switch", { name: SWITCH_NAME })
    await waitFor(() => {
      expect(toggle).not.toHaveAttribute("aria-disabled", "true")
      expect(toggle).toHaveAttribute("aria-checked", "true")
    })

    mockStorage.state.setItemError = new Error("persist failed")
    fireEvent.click(toggle)

    await waitFor(() => {
      expect(mockStorage.setItem).toHaveBeenCalledWith("local:analyticsEnabled", false)
      expect(toggle).toHaveAttribute("aria-checked", "true")
      expect(mockToastAdd).toHaveBeenCalledTimes(1)
      expect(mockToastAdd).toHaveBeenCalledWith({
        type: "error",
        title: SAVE_FAILED_TITLE,
      })
    })
  })

  it("并发快速切换时早先写入失败不会覆盖后续成功写入的状态", async () => {
    mockStorage.data.set("local:analyticsEnabled", true)
    renderFeatureAnalytics()

    const toggle = screen.getByRole("switch", { name: SWITCH_NAME })
    await waitFor(() => {
      expect(toggle).not.toHaveAttribute("aria-disabled", "true")
      expect(toggle).toHaveAttribute("aria-checked", "true")
    })

    const firstWrite = createDeferred<void>()
    mockStorage.setItem.mockImplementationOnce(() => firstWrite.promise)

    fireEvent.click(toggle)
    fireEvent.click(toggle)
    fireEvent.click(toggle)

    expect(toggle).toHaveAttribute("aria-checked", "false")

    await act(async () => {
      firstWrite.reject(new Error("first write failed"))
      await firstWrite.promise.catch(() => {})
    })

    await waitFor(() => {
      expect(mockStorage.setItem.mock.calls).toEqual([
        ["local:analyticsEnabled", false],
        ["local:analyticsEnabled", true],
        ["local:analyticsEnabled", false],
      ])
      expect(mockStorage.data.get("local:analyticsEnabled")).toBe(false)
      expect(toggle).toHaveAttribute("aria-checked", "false")
    })
    expect(mockToastAdd).not.toHaveBeenCalled()
  })

  it("并发快速切换全部失败时回滚到存储真实值并仅弹一次 toast", async () => {
    mockStorage.data.set("local:analyticsEnabled", true)
    renderFeatureAnalytics()

    const toggle = screen.getByRole("switch", { name: SWITCH_NAME })
    await waitFor(() => {
      expect(toggle).not.toHaveAttribute("aria-disabled", "true")
      expect(toggle).toHaveAttribute("aria-checked", "true")
    })

    const firstWrite = createDeferred<void>()
    mockStorage.setItem
      .mockImplementationOnce(() => firstWrite.promise)
      .mockRejectedValueOnce(new Error("second write failed"))

    fireEvent.click(toggle)
    fireEvent.click(toggle)

    await act(async () => {
      firstWrite.reject(new Error("first write failed"))
      await firstWrite.promise.catch(() => {})
    })

    await waitFor(() => {
      expect(mockStorage.setItem.mock.calls).toEqual([
        ["local:analyticsEnabled", false],
        ["local:analyticsEnabled", true],
      ])
      expect(toggle).toHaveAttribute("aria-checked", "true")
      expect(mockToastAdd).toHaveBeenCalledTimes(1)
      expect(mockToastAdd).toHaveBeenCalledWith({
        type: "error",
        title: SAVE_FAILED_TITLE,
      })
    })
  })
})
