// @vitest-environment jsdom
import type { PrimitiveAtom } from "jotai"
import type { ReactNode } from "react"
import type { UsageStatisticsPromptStatus } from "@/utils/atoms/analytics"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import * as React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { usageStatisticsPromptStatusAtom } from "@/utils/atoms/analytics"
import {
  markUpdateIdsSeen,
  readSeenUpdateIds,
  UPDATES_CACHE_KEY,
  UPDATES_PAGE_URL,
  UPDATES_SEEN_IDS_KEY,
} from "@/utils/updates/feed"
import { WhatsNewFooter } from "../whats-new-footer"

const mockSidebarState = vi.hoisted(() => ({
  isMobile: false,
  openMobile: false,
}))

vi.mock("@/utils/i18n", () => ({
  i18n: { t: (key: string) => (key === "options.whatsNew.description" ? "费用说明" : key) },
}))

vi.mock("i18next", () => ({
  default: { language: "zh-CN" },
}))

vi.mock("@/assets/icons/meowtabby.png?url", () => ({ default: "meow-logo.png" }))

vi.mock("@iconify/react", () => ({
  Icon: ({ className, icon }: { className?: string; icon: string }) => (
    <span
      aria-hidden="true"
      className={className}
      data-icon={icon}
      data-testid="whats-new-footer-icon"
    />
  ),
}))

vi.mock("@/utils/atoms/analytics", async () => {
  const { atom } = await import("jotai")
  return {
    usageStatisticsPromptStatusAtom: atom<UsageStatisticsPromptStatus>("closed"),
  }
})

vi.mock("@/components/ui/base-ui/sidebar", () => ({
  SidebarMenu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SidebarMenuButton: ({ children, ...props }: React.ComponentProps<"button">) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  SidebarMenuItem: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  useSidebar: () => mockSidebarState,
}))

vi.mock("@/components/ui/base-ui/popover", async () => {
  const React = await import("react")

  interface PopoverContextValue {
    open: boolean
    onOpenChange?: (open: boolean) => void
  }

  const PopoverContext = React.createContext<PopoverContextValue | null>(null)

  function usePopoverContext() {
    const context = React.use(PopoverContext)
    if (!context) {
      throw new Error("Popover components must be used within Popover.")
    }
    return context
  }

  function Popover({
    children,
    open = false,
    onOpenChange,
  }: {
    children: ReactNode
    open?: boolean
    onOpenChange?: (open: boolean) => void
  }) {
    const contextValue = React.useMemo(() => ({ open, onOpenChange }), [open, onOpenChange])
    return <PopoverContext value={contextValue}>{children}</PopoverContext>
  }

  function PopoverTrigger({
    children,
    render: renderElement,
  }: {
    children: ReactNode
    render?: React.ReactElement<React.ComponentProps<"button">>
  }) {
    const { open, onOpenChange } = usePopoverContext()

    if (renderElement && React.isValidElement(renderElement)) {
      const originalOnClick = renderElement.props.onClick

      // eslint-disable-next-line react/no-clone-element
      return React.cloneElement(renderElement, {
        children,
        onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
          originalOnClick?.(event)
          onOpenChange?.(!open)
        },
      })
    }

    return (
      <button type="button" onClick={() => onOpenChange?.(!open)}>
        {children}
      </button>
    )
  }

  function PopoverContent({
    children,
    initialFocus,
  }: {
    children: ReactNode
    initialFocus?: boolean
  }) {
    const { open } = usePopoverContext()
    return open ? (
      <div
        data-initial-focus={String(initialFocus ?? true)}
        data-testid="whats-new-popover-content"
      >
        {children}
      </div>
    ) : null
  }

  return {
    Popover,
    PopoverContent,
    PopoverTrigger,
  }
})

const writableStatsPromptAtom =
  usageStatisticsPromptStatusAtom as unknown as PrimitiveAtom<UsageStatisticsPromptStatus>

function createTestStore(statsStatus: UsageStatisticsPromptStatus = "closed") {
  const store = createStore()
  store.set(writableStatsPromptAtom, statsStatus)
  return store
}

function renderWhatsNewFooter(store = createTestStore()) {
  return {
    store,
    ...render(
      <Provider store={store}>
        <WhatsNewFooter />
      </Provider>,
    ),
  }
}

function setDocumentVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: state,
  })
}

const originalVisibilityDescriptor = Object.getOwnPropertyDescriptor(document, "visibilityState")

beforeEach(() => {
  localStorage.removeItem(UPDATES_CACHE_KEY)
  localStorage.removeItem(UPDATES_SEEN_IDS_KEY)
  mockSidebarState.isMobile = false
  mockSidebarState.openMobile = false
  setDocumentVisibility("visible")
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  localStorage.removeItem(UPDATES_CACHE_KEY)
  localStorage.removeItem(UPDATES_SEEN_IDS_KEY)
  if (originalVisibilityDescriptor) {
    Object.defineProperty(document, "visibilityState", originalVisibilityDescriptor)
  } else {
    setDocumentVisibility("visible")
  }
})

describe("whatsNewFooter", () => {
  it("falls back to local copy without unread indicators or close button", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"))

    renderWhatsNewFooter()
    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledTimes(1)
    })

    expect(screen.queryByTestId("whats-new-unread-dot")).not.toBeInTheDocument()
    expect(screen.queryByTestId("whats-new-unread-badge")).not.toBeInTheDocument()
    expect(screen.queryByTestId("whats-new-popover-content")).not.toBeInTheDocument()

    const trigger = screen.getByRole("button", { name: "options.whatsNew.trigger" })
    fireEvent.click(trigger)

    const popover = screen.getByTestId("whats-new-popover-content")
    expect(popover).toHaveAttribute("data-initial-focus", "true")
    expect(screen.getByTestId("whats-new-tag")).toHaveTextContent("options.whatsNew.trigger")
    const link = screen.getByRole("link")
    expect(link).toHaveAttribute("href", UPDATES_PAGE_URL)
    expect(screen.getByText("费用说明")).toBeInTheDocument()
    expect(screen.getByAltText("MeowTabby")).toHaveAttribute("src", "meow-logo.png")
    expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "options.whatsNew.close" })).not.toBeInTheDocument()

    fireEvent.click(trigger)
    expect(screen.queryByTestId("whats-new-popover-content")).not.toBeInTheDocument()
  })

  it("shows unread dot, badge, and feed tag for a single remote item, and clears on click", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          version: 1,
          pageUrl: UPDATES_PAGE_URL,
          items: [
            {
              id: "builtin-ai-pricing",
              tag: { zh: "收费说明", en: "Billing" },
              title: { zh: "内置AI费用说明", en: "Built-in AI Pricing" },
              summary: { zh: "测试期间使用 xxxyyy", en: "Official pricing" },
              image: "/meowtabby/updates/builtin-ai-pricing.svg",
              imageAlt: { zh: "费用横幅", en: "Pricing banner" },
              extensionBanner: { enabled: true, order: 1 },
            },
          ],
        }),
        { status: 200 },
      ),
    )

    renderWhatsNewFooter()

    await waitFor(() => {
      expect(screen.getByTestId("whats-new-unread-badge")).toHaveTextContent("1")
    })
    expect(screen.getByTestId("whats-new-unread-dot")).toBeInTheDocument()
    expect(screen.queryByTestId("whats-new-popover-content")).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "options.whatsNew.trigger" }))

    expect(screen.getByTestId("whats-new-popover-content")).toHaveAttribute(
      "data-initial-focus",
      "true",
    )
    expect(screen.getByTestId("whats-new-tag")).toHaveTextContent("收费说明")
    expect(
      screen.getByText("测试期间使用 x\u00ADx\u00ADx\u00ADy\u00ADy\u00ADy"),
    ).toBeInTheDocument()
    expect(screen.getByText("内置AI费用说明")).toBeInTheDocument()
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      `${UPDATES_PAGE_URL}#builtin-ai-pricing`,
    )
    expect(screen.getByAltText("费用横幅")).toHaveAttribute(
      "src",
      "https://netxmeow.top/meowtabby/updates/builtin-ai-pricing.svg",
    )
    expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument()
    expect(screen.queryByTestId("whats-new-unread-dot")).not.toBeInTheDocument()
    expect(screen.queryByTestId("whats-new-unread-badge")).not.toBeInTheDocument()
    expect(readSeenUpdateIds()).toEqual(["builtin-ai-pricing"])
  })

  it("opens directly on the first unread item and supports carousel navigation", async () => {
    markUpdateIdsSeen(["item-1"])

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          version: 1,
          pageUrl: UPDATES_PAGE_URL,
          items: [
            {
              id: "item-1",
              title: { zh: "公告一", en: "Notice 1" },
              summary: { zh: "内容一", en: "Body 1" },
              image: "/meowtabby/updates/1.svg",
              extensionBanner: { enabled: true, order: 1 },
            },
            {
              id: "item-2",
              title: { zh: "公告二", en: "Notice 2" },
              summary: { zh: "内容二", en: "Body 2" },
              image: "/meowtabby/updates/2.svg",
              extensionBanner: { enabled: true, order: 2 },
            },
          ],
        }),
        { status: 200 },
      ),
    )

    renderWhatsNewFooter()

    await waitFor(() => {
      expect(screen.getByTestId("whats-new-unread-badge")).toHaveTextContent("1")
    })

    fireEvent.click(screen.getByRole("button", { name: "options.whatsNew.trigger" }))

    expect(screen.getByTestId("whats-new-tag")).toHaveTextContent("options.whatsNew.trigger")
    expect(screen.getByText("内容二")).toBeInTheDocument()
    expect(screen.getByRole("link")).toHaveAttribute("href", `${UPDATES_PAGE_URL}#item-2`)
    expect(screen.queryByTestId("whats-new-unread-dot")).not.toBeInTheDocument()
    expect(screen.queryByTestId("whats-new-unread-badge")).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Previous" }))
    expect(screen.getByText("内容一")).toBeInTheDocument()
    expect(screen.getByRole("link")).toHaveAttribute("href", `${UPDATES_PAGE_URL}#item-1`)
  })

  it("auto-opens an important announcement once without stealing focus and keeps remaining unread count", async () => {
    const feedPayload = JSON.stringify({
      version: 1,
      pageUrl: UPDATES_PAGE_URL,
      items: [
        {
          id: "item-normal",
          title: { zh: "普通更新", en: "Regular update" },
          summary: { zh: "普通内容", en: "Regular body" },
          extensionBanner: { enabled: true, order: 1 },
        },
        {
          id: "item-important",
          title: { zh: "重要公告", en: "Important notice" },
          summary: { zh: "重要内容", en: "Important body" },
          extensionBanner: { enabled: true, autoOpen: true, order: 2 },
        },
      ],
    })

    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(new Response(feedPayload, { status: 200 })),
    )

    const { unmount } = renderWhatsNewFooter()

    await waitFor(() => {
      expect(screen.getByTestId("whats-new-popover-content")).toBeInTheDocument()
    })

    expect(screen.getByTestId("whats-new-popover-content")).toHaveAttribute(
      "data-initial-focus",
      "false",
    )
    expect(screen.getByTestId("whats-new-tag")).toHaveTextContent("options.whatsNew.importantTag")
    expect(screen.getByText("重要内容")).toBeInTheDocument()
    expect(readSeenUpdateIds()).toEqual(["item-important"])
    expect(screen.getByTestId("whats-new-unread-dot")).toBeInTheDocument()
    expect(screen.getByTestId("whats-new-unread-badge")).toHaveTextContent("1")

    fireEvent.click(screen.getByRole("button", { name: "Previous" }))
    expect(screen.getByText("普通内容")).toBeInTheDocument()
    expect(screen.queryByTestId("whats-new-unread-dot")).not.toBeInTheDocument()
    expect(screen.queryByTestId("whats-new-unread-badge")).not.toBeInTheDocument()
    expect(readSeenUpdateIds()).toEqual(["item-important", "item-normal"])

    unmount()
    renderWhatsNewFooter()

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledTimes(2)
    })
    expect(screen.queryByTestId("whats-new-popover-content")).not.toBeInTheDocument()
  })

  it("defers auto-open for the session when usage statistics prompt is shown", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          version: 1,
          pageUrl: UPDATES_PAGE_URL,
          items: [
            {
              id: "item-important",
              title: { zh: "重要公告", en: "Important notice" },
              summary: { zh: "重要内容", en: "Important body" },
              extensionBanner: { enabled: true, autoOpen: true, order: 1 },
            },
          ],
        }),
        { status: 200 },
      ),
    )

    const store = createTestStore("open")
    renderWhatsNewFooter(store)

    await waitFor(() => {
      expect(screen.getByTestId("whats-new-unread-badge")).toHaveTextContent("1")
    })
    expect(screen.getByTestId("whats-new-unread-dot")).toBeInTheDocument()
    expect(screen.queryByTestId("whats-new-popover-content")).not.toBeInTheDocument()

    act(() => {
      store.set(writableStatsPromptAtom, "closed")
    })

    expect(screen.queryByTestId("whats-new-popover-content")).not.toBeInTheDocument()
    expect(screen.getByTestId("whats-new-unread-dot")).toBeInTheDocument()
    expect(readSeenUpdateIds()).toEqual([])
  })

  it("waits until a hidden tab becomes visible before auto-opening", async () => {
    setDocumentVisibility("hidden")

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          version: 1,
          pageUrl: UPDATES_PAGE_URL,
          items: [
            {
              id: "item-important",
              title: { zh: "重要公告", en: "Important notice" },
              summary: { zh: "重要内容", en: "Important body" },
              extensionBanner: { enabled: true, autoOpen: true, order: 1 },
            },
          ],
        }),
        { status: 200 },
      ),
    )

    renderWhatsNewFooter()

    await waitFor(() => {
      expect(screen.getByTestId("whats-new-unread-badge")).toHaveTextContent("1")
    })
    expect(screen.queryByTestId("whats-new-popover-content")).not.toBeInTheDocument()
    expect(readSeenUpdateIds()).toEqual([])

    act(() => {
      setDocumentVisibility("visible")
      document.dispatchEvent(new Event("visibilitychange"))
    })

    await waitFor(() => {
      expect(screen.getByTestId("whats-new-popover-content")).toBeInTheDocument()
    })
    expect(readSeenUpdateIds()).toEqual(["item-important"])
  })

  it("recovers gracefully when cached feed contains malformed numeric tag values", async () => {
    localStorage.setItem(
      UPDATES_CACHE_KEY,
      JSON.stringify({
        version: 1,
        pageUrl: UPDATES_PAGE_URL,
        items: [
          {
            id: "dirty-item",
            tag: { zh: 123 },
            title: { zh: "缓存标题" },
            summary: { zh: "缓存摘要" },
            extensionBanner: { enabled: true, order: 1 },
          },
        ],
      }),
    )
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"))

    renderWhatsNewFooter()
    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledTimes(1)
    })

    fireEvent.click(screen.getByRole("button", { name: "options.whatsNew.trigger" }))

    expect(screen.getByText("缓存标题")).toBeInTheDocument()
    expect(screen.getByText("缓存摘要")).toBeInTheDocument()
    expect(screen.getByTestId("whats-new-tag")).toHaveTextContent("options.whatsNew.trigger")
  })

  it("pauses carousel and does not mark unseen slides read while the tab is hidden", async () => {
    vi.useFakeTimers()

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          version: 1,
          pageUrl: UPDATES_PAGE_URL,
          items: [
            {
              id: "item-important",
              title: { zh: "重要公告", en: "Important notice" },
              summary: { zh: "重要内容", en: "Important body" },
              extensionBanner: { enabled: true, autoOpen: true, order: 1 },
            },
            {
              id: "item-normal",
              title: { zh: "普通更新", en: "Regular update" },
              summary: { zh: "普通内容", en: "Regular body" },
              extensionBanner: { enabled: true, order: 2 },
            },
          ],
        }),
        { status: 200 },
      ),
    )

    renderWhatsNewFooter()

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(screen.getByTestId("whats-new-popover-content")).toBeInTheDocument()
    expect(screen.getByText("重要内容")).toBeInTheDocument()
    expect(readSeenUpdateIds()).toEqual(["item-important"])

    act(() => {
      setDocumentVisibility("hidden")
      document.dispatchEvent(new Event("visibilitychange"))
    })

    act(() => {
      vi.advanceTimersByTime(15_000)
    })

    expect(screen.getByText("重要内容")).toBeInTheDocument()
    expect(screen.queryByText("普通内容")).not.toBeInTheDocument()
    expect(readSeenUpdateIds()).toEqual(["item-important"])

    act(() => {
      setDocumentVisibility("visible")
      document.dispatchEvent(new Event("visibilitychange"))
    })

    act(() => {
      vi.advanceTimersByTime(6_000)
    })

    expect(screen.getByText("普通内容")).toBeInTheDocument()
    expect(readSeenUpdateIds()).toEqual(["item-important", "item-normal"])
  })
})
