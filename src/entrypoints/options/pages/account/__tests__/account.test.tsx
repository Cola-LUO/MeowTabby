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
  setBillingSession: vi.fn<(...args: any[]) => any>(),
  clearBillingSession: vi.fn<(...args: any[]) => any>().mockResolvedValue(undefined),
  onBillingSessionChanged: vi.fn<(...args: any[]) => any>().mockReturnValue(() => {}),
}))
vi.mock("@/utils/billing/rest", () => ({
  billingLogin: vi.fn<(...args: any[]) => any>(),
  billingForgotPassword: vi.fn<(...args: any[]) => any>(),
  billingResetPassword: vi.fn<(...args: any[]) => any>(),
  billingLogout: vi.fn<(...args: any[]) => any>(),
  billingMe: vi.fn<(...args: any[]) => any>(),
}))

import {
  billingForgotPassword,
  billingLogin,
  billingMe,
  billingResetPassword,
} from "@/utils/billing/rest"
import {
  getBillingSession,
  onBillingSessionChanged,
  setBillingSession,
} from "@/utils/billing/session"
import { AccountPage, createSinglePeakG2CapsulePath } from "../index"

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

  it("offers website login without asking for credentials in settings", async () => {
    vi.mocked(getBillingSession).mockResolvedValue(null)
    renderPage()
    const login = await screen.findByRole("link", { name: "account.login" })
    expect(login).toHaveAttribute("href", "https://netxmeow.top/meowtabby/login/")
    expect(login).toHaveAttribute("target", "_blank")
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("options.account.title")
    expect(screen.queryByLabelText("billing.login.email")).toBeNull()
    expect(screen.queryByLabelText("billing.login.password")).toBeNull()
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
    expect(screen.queryByRole("link", { name: "account.login" })).toBeNull()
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
      total_recharged: "5.0000",
      total_spent: "1.8600",
      total_tokens: 123,
      recent_calls: [],
    })
    renderPage()
    await waitFor(() => {
      expect(screen.getByText("3.1400")).toBeTruthy()
      expect(screen.getByText("314")).toBeTruthy()
    })
    expect(screen.getByText("billing.account.points")).toBeTruthy()
    expect(screen.getByText("a@b.c")).toBeTruthy()
    // 登录后顶部主标题切换为「账户信息」，且不再重复渲染二级「账户信息」标题
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("billing.account.infoTitle")
    expect(screen.getAllByText("billing.account.infoTitle")).toHaveLength(1)
    expect(screen.queryByText("options.account.title")).toBeNull()
  })

  it("change password: sends code to login email, then resets and auto re-logs in", async () => {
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
    vi.mocked(billingForgotPassword).mockResolvedValue({ message: "ok" })
    vi.mocked(billingResetPassword).mockResolvedValue({ message: "ok" })
    vi.mocked(billingLogin).mockResolvedValue({
      session_id: "sess-2",
      user_id: "u1",
      expires_in_days: 7,
    })
    renderPage()
    await waitFor(() => screen.getByText("billing.account.infoTitle"))
    // 打开修改密码表单：验证码、新密码、确认新密码输入框同页可见
    fireEvent.click(screen.getByText("billing.account.changePassword"))
    expect(screen.getByLabelText("billing.changePassword.code")).toBeTruthy()
    expect(screen.getByLabelText("billing.changePassword.newPassword")).toBeTruthy()
    expect(screen.getByLabelText("billing.changePassword.confirmPassword")).toBeTruthy()
    // 发送验证码（到登录邮箱），按钮变为「重新发送」
    fireEvent.click(screen.getByText("billing.reset.sendCode"))
    await waitFor(() => {
      expect(billingForgotPassword).toHaveBeenCalledWith("a@b.c")
    })
    await waitFor(() => screen.getByText("billing.reset.resend"))
    // 提交 → /reset-password → 吊销旧会话后自动用新密码重登 → 本地会话刷新
    fireEvent.change(screen.getByLabelText("billing.changePassword.code"), {
      target: { value: "123456" },
    })
    fireEvent.change(screen.getByLabelText("billing.changePassword.newPassword"), {
      target: { value: "newpass1" },
    })
    fireEvent.change(screen.getByLabelText("billing.changePassword.confirmPassword"), {
      target: { value: "newpass1" },
    })
    fireEvent.click(screen.getByText("billing.changePassword.submit"))
    await waitFor(() => {
      expect(billingResetPassword).toHaveBeenCalledWith({
        email: "a@b.c",
        code: "123456",
        newPassword: "newpass1",
      })
      expect(billingLogin).toHaveBeenCalledWith({ email: "a@b.c", password: "newpass1" })
      expect(setBillingSession).toHaveBeenCalledWith({
        sessionId: "sess-2",
        email: "a@b.c",
        displayName: "喵",
      })
    })
    // 成功后回到账户信息视图并提示已修改
    await waitFor(() => {
      expect(screen.getByText("billing.changePassword.success")).toBeTruthy()
    })
  })

  it("change password: mismatched confirm password blocks submission", async () => {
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
    await waitFor(() => screen.getByText("billing.account.infoTitle"))
    fireEvent.click(screen.getByText("billing.account.changePassword"))
    fireEvent.change(screen.getByLabelText("billing.changePassword.code"), {
      target: { value: "123456" },
    })
    fireEvent.change(screen.getByLabelText("billing.changePassword.newPassword"), {
      target: { value: "newpass1" },
    })
    fireEvent.change(screen.getByLabelText("billing.changePassword.confirmPassword"), {
      target: { value: "different1" },
    })
    fireEvent.click(screen.getByText("billing.changePassword.submit"))
    // 两次新密码不一致：前端拦截，显示错误且不请求后端
    await waitFor(() => {
      expect(screen.getByText("billing.errors.passwordMismatch")).toBeTruthy()
    })
    expect(billingResetPassword).not.toHaveBeenCalled()
  })
})
