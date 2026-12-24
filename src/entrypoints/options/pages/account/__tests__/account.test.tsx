// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/env", () => ({
  env: {
    WXT_BILLING_API_URL: "https://billing.test",
    WXT_OFFICIAL_SITE_ORIGINS: ["https://netxmeow.top"],
  },
}))

vi.mock("@/utils/billing/session", () => ({
  getBillingSession: vi.fn<(...args: any[]) => any>(),
  clearBillingSession: vi.fn<(...args: any[]) => any>().mockResolvedValue(undefined),
  onBillingSessionChanged: vi.fn<(...args: any[]) => any>().mockReturnValue(() => {}),
}))
vi.mock("@/utils/billing/rest", () => ({
  billingLogout: vi.fn<(...args: any[]) => any>(),
  billingMe: vi.fn<(...args: any[]) => any>(),
}))

import { billingMe } from "@/utils/billing/rest"
import { getBillingSession, onBillingSessionChanged } from "@/utils/billing/session"
import { i18n } from "@/utils/i18n"
import { AccountPage, createSinglePeakG2CapsulePath, createSquircleCardPath } from "../index"

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <AccountPage />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe("AccountPage", () => {
  it("在标题区域显示单峰连续曲率胶囊样式的官网按钮", async () => {
    const rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 124,
      height: 34,
      top: 0,
      left: 0,
      right: 124,
      bottom: 34,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })
    try {
      vi.mocked(getBillingSession).mockResolvedValue(null)
      renderPage()
      const website = await screen.findByRole("link", { name: "popup.more.projectWebsite" })
      expect(website).toHaveAttribute("href", "https://netxmeow.top/meowtabby/")
      expect(website).toHaveAttribute("target", "_blank")
      expect(website).toHaveClass("h-[34px]", "min-w-[124px]")
      expect(website.closest("header")).not.toBeNull()

      const svg = website.querySelector("svg[aria-hidden='true']")
      expect(svg).not.toBeNull()
      expect(svg).toHaveClass("-inset-px")
      expect(svg).toHaveAttribute("viewBox", "0 0 124 34")
      const capsulePath = svg?.querySelector("path")
      expect(capsulePath).toHaveAttribute("d", createSinglePeakG2CapsulePath(123, 33, 0.32, 40))
    } finally {
      rectSpy.mockRestore()
    }
  })

  it("createSinglePeakG2CapsulePath 使用单峰参数生成闭合路径", () => {
    const g2Path = createSinglePeakG2CapsulePath(124, 34, 0.32, 40)
    const circlePath = createSinglePeakG2CapsulePath(124, 34, 0, 40)
    expect(g2Path.startsWith("M ")).toBe(true)
    expect(g2Path.endsWith(" Z")).toBe(true)
    expect(g2Path).not.toBe(circlePath)
    expect(g2Path).toContain("M 23.24 0 L 100.76 0")
    expect(circlePath).toContain("M 17.00 0 L 107.00 0")
    expect(createSinglePeakG2CapsulePath(0, 34)).toBe("")
  })

  it("createSquircleCardPath 使用三次贝塞尔连续曲率参数生成闭合路径", () => {
    const squirclePath = createSquircleCardPath(672, 260, 28, 82, 0)
    const circlePath = createSquircleCardPath(672, 260, 28, 0, 0)
    const insetStrokePath = createSquircleCardPath(672, 260, 27.5, 82, 0.5)

    expect(
      squirclePath.startsWith("M 39.94 0.00 L 632.06 0.00 C 667.89 0.00 672.00 4.11 672.00 39.94"),
    ).toBe(true)
    expect(squirclePath.endsWith(" Z")).toBe(true)
    expect(squirclePath).not.toBe(circlePath)
    expect(circlePath.startsWith("M 28.00 0.00 L 644.00 0.00")).toBe(true)
    expect(insetStrokePath.startsWith("M ")).toBe(true)
    expect(insetStrokePath).toContain(" 0.50 L ")
    expect(insetStrokePath).toContain(" C ")
    expect(insetStrokePath.endsWith(" Z")).toBe(true)
    expect(createSquircleCardPath(1, 260, 28, 82, 0.5)).toBe("")
    expect(createSquircleCardPath(672, 0, 28, 82, 0)).toBe("")
  })

  it("已登录卡片使用 28px/82% 三次贝塞尔连续曲率外框描边", async () => {
    const rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 672,
      height: 260,
      top: 0,
      left: 0,
      right: 672,
      bottom: 260,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })
    try {
      vi.mocked(getBillingSession).mockResolvedValue({
        sessionId: "sess-1",
        email: "a@b.c",
        displayName: "喵",
        signedInAt: 1,
      })
      vi.mocked(billingMe).mockResolvedValue({
        user_id: "u1",
        email: "a@b.c",
        display_name: "喵",
        email_verified: true,
        balance: "3.1400",
        cash_balance: "3.1400",
        has_debt: false,
        gift_balance: "0.0000",
        permanent_gift_balance: "0.0000",
        expiring_gift_balance: "0.0000",
        gift_expiring_30d: "0.0000",
        active_gifts: [],
        total_recharged: "5.0000",
        total_spent: "1.8600",
        total_tokens: 123,
        recent_calls: [],
      })
      renderPage()
      await waitFor(() => {
        const cardSvg = document.querySelector("#billing-account-overview svg[aria-hidden='true']")
        expect(cardSvg).not.toBeNull()
        expect(cardSvg).toHaveAttribute("viewBox", "0 0 672 260")
        expect(cardSvg?.querySelector("path")).toHaveAttribute(
          "d",
          createSquircleCardPath(672, 260, 27.5, 82, 0.5),
        )
        const cardSurface = cardSvg?.previousElementSibling
        expect(cardSurface).toHaveClass(
          "bg-[linear-gradient(180deg,#fbf3e4_0%,#ffffff_52%,#ffffff_100%)]",
        )
        expect(cardSurface?.firstElementChild).not.toHaveClass(
          "bg-[linear-gradient(135deg,rgba(166,113,39,0.10),transparent_65%)]",
        )
        const dividers = cardSurface?.querySelectorAll("div.mx-6\\.5.h-px[aria-hidden='true']")
        expect(dividers).toHaveLength(2)
        for (const divider of dividers ?? []) {
          expect(divider).toHaveClass(
            "bg-[rgba(120,82,36,0.09)]",
            "dark:bg-[rgba(217,155,67,0.14)]",
          )
        }
        expect(cardSurface?.querySelectorAll(".border-t")).toHaveLength(0)
      })
    } finally {
      rectSpy.mockRestore()
    }
  })

  it("offers website login without asking for credentials in settings", async () => {
    vi.mocked(getBillingSession).mockResolvedValue(null)
    renderPage()
    const login = await screen.findByRole("link", { name: "account.loginOrRegister" })
    expect(login).toHaveAttribute("href", "https://netxmeow.top/meowtabby/login/?from=extension")
    expect(login).toHaveAttribute("target", "_blank")
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("options.account.title")
    expect(document.querySelector("input[type='password']")).toBeNull()
  })

  it("shows the signed-in account when the website session reaches extension storage", async () => {
    vi.mocked(getBillingSession).mockResolvedValue(null)
    renderPage()
    await screen.findByRole("heading", { level: 1 })

    act(() => {
      const onSessionChanged = vi.mocked(onBillingSessionChanged).mock.calls[0]![0]
      onSessionChanged({
        sessionId: "website-session",
        email: "web@example.com",
        displayName: null,
        signedInAt: 1,
      })
    })

    expect(await screen.findByText("web@example.com")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "account.loginOrRegister" })).toBeNull()
    expect(billingMe).toHaveBeenCalledWith("website-session")
  })

  it("shows balance and logout when signed in", async () => {
    vi.mocked(getBillingSession).mockResolvedValue({
      sessionId: "sess-1",
      email: "a@b.c",
      displayName: "喵",
      signedInAt: 1,
    })
    vi.mocked(billingMe).mockResolvedValue({
      user_id: "u1",
      email: "a@b.c",
      display_name: "喵",
      email_verified: true,
      balance: "3.1400",
      cash_balance: "3.1400",
      has_debt: false,
      gift_balance: "0.0000",
      permanent_gift_balance: "0.0000",
      expiring_gift_balance: "0.0000",
      gift_expiring_30d: "0.0000",
      active_gifts: [],
      total_recharged: "5.0000",
      total_spent: "1.8600",
      total_tokens: 123,
      recent_calls: [],
    })
    renderPage()
    await waitFor(() => {
      expect(screen.getByText("3.14")).toBeTruthy()
      expect(screen.getAllByText("314")).toHaveLength(2)
    })
    expect(screen.getByText("billing.account.totalBalance")).toBeTruthy()
    expect(screen.getByText("billing.account.cashBalance")).toBeTruthy()
    expect(screen.getByText("billing.account.cashBalanceUnit")).toBeTruthy()
    expect(screen.getByText("billing.account.cashPoints")).toBeTruthy()
    expect(screen.getByText("billing.account.cashPointsRate")).toBeTruthy()
    expect(screen.getByText("billing.account.giftPoints")).toBeTruthy()
    expect(screen.getByText("billing.account.giftPointsSub")).toBeTruthy()
    expect(screen.getByText("billing.account.emailPrefix")).toBeTruthy()
    expect(screen.getByText("0")).toBeTruthy()
    expect(screen.queryByText("billing.account.debtBadge")).toBeNull()
    expect(screen.queryByText("billing.account.giftExpiringHighlight")).toBeNull()
    expect(screen.getByText("a@b.c")).toBeTruthy()
    // 顶部无外部分割线，30日过期提示行占位隐藏保持卡片等高
    const sectionHeading = document.querySelector("#billing-account-overview > h2")
    expect(sectionHeading).toHaveClass("hidden")
    const reservedExpiring = document.querySelector(
      "#billing-account-overview p[aria-hidden='true']",
    )
    expect(reservedExpiring).toHaveClass("invisible")
    // 3 列明细无彩色圆点指示器
    const threeColGrid = screen
      .getByText("billing.account.cashBalance")
      .closest(".sm\\:grid-cols-3")
    expect(threeColGrid).not.toBeNull()
    expect(threeColGrid?.querySelectorAll(".rounded-full")).toHaveLength(0)
    // 登录后顶部主标题切换为「账户信息」，且不再重复渲染二级「账户信息」标题
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("billing.account.infoTitle")
    expect(screen.getAllByText("billing.account.infoTitle")).toHaveLength(1)
    expect(screen.queryByText("options.account.title")).toBeNull()
  })

  it("renders three-book breakdown, 2-decimal cash, thousands commas, and 30d expiring notice", async () => {
    const tSpy = vi.spyOn(i18n, "t")
    vi.mocked(getBillingSession).mockResolvedValue({
      sessionId: "sess-1",
      email: "a@b.c",
      displayName: "喵",
      signedInAt: 1,
    })
    vi.mocked(billingMe).mockResolvedValue({
      user_id: "u1",
      email: "a@b.c",
      display_name: "喵",
      email_verified: true,
      balance: 11.3123 as unknown as string,
      cash_balance: 10.3123,
      has_debt: false,
      gift_balance: 1,
      permanent_gift_balance: 0.5,
      expiring_gift_balance: 0.5,
      gift_expiring_30d: 0.5,
      active_gifts: [
        { grant_id: "gr_1", amount: 0.5, remaining: 0.5, expires_at: "2027-01-10T00:00:00+00:00" },
      ],
      total_recharged: "15.0000",
      total_spent: "4.6877",
      total_tokens: 123,
      recent_calls: [],
    })
    renderPage()
    await waitFor(() => {
      expect(screen.getByText("1,131.23")).toBeTruthy()
    })
    expect(screen.getByText("10.31")).toBeTruthy()
    expect(screen.getByText("1,031.23")).toBeTruthy()
    expect(screen.getByText("100")).toBeTruthy()
    const highlight = screen.getByText("billing.account.giftExpiringHighlight")
    expect(highlight.closest("p")).not.toHaveClass("invisible")
    expect(highlight.closest("p")).toHaveAttribute("aria-hidden", "false")
    expect(tSpy).toHaveBeenCalledWith("billing.account.giftExpiringHighlight", ["50"])
    expect(screen.queryByText("billing.account.debtBadge")).toBeNull()
    tSpy.mockRestore()
  })

  it("shows debt badge when has_debt is true and keeps gift row visible at 0", async () => {
    vi.mocked(getBillingSession).mockResolvedValue({
      sessionId: "sess-1",
      email: "a@b.c",
      displayName: "喵",
      signedInAt: 1,
    })
    vi.mocked(billingMe).mockResolvedValue({
      user_id: "u1",
      email: "a@b.c",
      display_name: "喵",
      email_verified: true,
      balance: -0.5 as unknown as string,
      cash_balance: -0.5,
      has_debt: true,
      gift_balance: 0,
      permanent_gift_balance: 0,
      expiring_gift_balance: 0,
      gift_expiring_30d: 0,
      active_gifts: [],
      total_recharged: "1.0000",
      total_spent: "1.5000",
      total_tokens: 200,
      recent_calls: [],
    })
    renderPage()
    await waitFor(() => {
      expect(screen.getByText("billing.account.debtBadge")).toBeTruthy()
    })
    expect(screen.getAllByText("-50")).toHaveLength(2)
    expect(screen.getByText("-0.50")).toBeTruthy()
    expect(screen.getByText("0")).toBeTruthy()
    expect(screen.queryByText("billing.account.giftExpiringHighlight")).toBeNull()
  })

  it("opens rules popover on click and hover and closes on second click", async () => {
    vi.mocked(getBillingSession).mockResolvedValue({
      sessionId: "sess-1",
      email: "a@b.c",
      displayName: "喵",
      signedInAt: 1,
    })
    vi.mocked(billingMe).mockResolvedValue({
      user_id: "u1",
      email: "a@b.c",
      display_name: "喵",
      email_verified: true,
      balance: "12.3456",
      cash_balance: 12.3456,
      has_debt: false,
      gift_balance: 0,
      gift_expiring_30d: 0,
      total_recharged: "12.3456",
      total_spent: "0.0000",
      total_tokens: 0,
      recent_calls: [],
    })
    renderPage()
    const infoButton = await screen.findByRole("button", { name: "billing.account.rulesAriaLabel" })

    fireEvent.click(infoButton)
    await waitFor(() => {
      expect(screen.getByText("billing.account.rulesFormula")).toBeTruthy()
      expect(screen.getByText("billing.account.rulesGiftComposition")).toBeTruthy()
      expect(screen.getByText("billing.account.rulesDeductionOrder")).toBeTruthy()
      expect(screen.getByText("billing.account.rulesRefundPolicy")).toBeTruthy()
    })

    fireEvent.click(infoButton)
    await waitFor(() => {
      expect(screen.queryByText("billing.account.rulesFormula")).toBeNull()
    })

    fireEvent.mouseEnter(infoButton)
    await waitFor(() => {
      expect(screen.getByText("billing.account.rulesFormula")).toBeTruthy()
    })
  })

  it("gracefully falls back when /me omits new three-book fields", async () => {
    vi.mocked(getBillingSession).mockResolvedValue({
      sessionId: "sess-1",
      email: "a@b.c",
      displayName: "喵",
      signedInAt: 1,
    })
    vi.mocked(billingMe).mockResolvedValue({
      user_id: "u1",
      email: "a@b.c",
      display_name: "喵",
      email_verified: true,
      balance: "2.5000",
      total_recharged: "5.0000",
      total_spent: "2.5000",
      total_tokens: 50,
      recent_calls: [],
    })
    renderPage()
    await waitFor(() => {
      expect(screen.getByText("2.50")).toBeTruthy()
    })
    expect(screen.getAllByText("250")).toHaveLength(2)
    expect(screen.getByText("0")).toBeTruthy()
    expect(screen.queryByText("billing.account.debtBadge")).toBeNull()
    expect(screen.queryByText("billing.account.giftExpiringHighlight")).toBeNull()
    expect(document.querySelector("#billing-account-overview p[aria-hidden='true']")).toHaveClass(
      "invisible",
    )
  })

  it("links change password to the website without rendering inline password inputs", async () => {
    vi.mocked(getBillingSession).mockResolvedValue({
      sessionId: "sess-1",
      email: "a@b.c",
      displayName: "喵",
      signedInAt: 1,
    })
    vi.mocked(billingMe).mockResolvedValue({
      user_id: "u1",
      email: "a@b.c",
      display_name: "喵",
      email_verified: true,
      balance: "3.1400",
      total_recharged: "5.0000",
      total_spent: "1.8600",
      total_tokens: 123,
      recent_calls: [],
    })
    renderPage()
    const changePasswordLink = await screen.findByRole("link", {
      name: "billing.account.changePassword",
    })
    const logoutButton = screen.getByRole("button", { name: "account.logout" })
    expect(changePasswordLink).toHaveAttribute(
      "href",
      "https://netxmeow.top/meowtabby/change-password/?from=extension",
    )
    expect(changePasswordLink).toHaveAttribute("target", "_blank")
    expect(changePasswordLink).toHaveClass(
      "border-transparent",
      "dark:border-transparent",
      "shadow-xs",
    )
    expect(changePasswordLink).not.toHaveClass("border-border", "dark:border-input")
    expect(logoutButton).toHaveClass("border-transparent", "dark:border-transparent", "shadow-xs")
    expect(logoutButton).not.toHaveClass("border-border", "dark:border-input")
    expect(document.querySelector("input[type='password']")).toBeNull()
  })
})
