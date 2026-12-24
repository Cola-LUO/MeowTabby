import type { BillingSession } from "@/utils/billing/types"
import { IconArrowUpRight } from "@tabler/icons-react"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useLayoutEffect, useRef, useState } from "react"
import meowLogo from "@/assets/icons/meowtabby.png?url&no-inline"
import { Button, buttonVariants } from "@/components/ui/base-ui/button"
import { Input } from "@/components/ui/base-ui/input"
import { Label } from "@/components/ui/base-ui/label"
import { useBillingSession } from "@/hooks/use-billing-session"
import { formatBalanceAsPoints } from "@/utils/billing/points"
import {
  billingForgotPassword,
  billingLogin,
  billingLogout,
  billingMe,
  billingResetPassword,
} from "@/utils/billing/rest"
import { clearBillingSession, setBillingSession } from "@/utils/billing/session"
import { BILLING_LOGIN_URL } from "@/utils/billing/website"
import { i18n } from "@/utils/i18n"
import { logger } from "@/utils/logger"
import { cn } from "@/utils/styles/utils"
import { ConfigSection } from "../../components/config-section"
import { PageLayout } from "../../components/page-layout"

function ErrorText({ message }: { message: string | null }) {
  if (!message) return null
  return <p className="text-sm text-destructive">{message}</p>
}

function ChangePasswordForm({
  email,
  displayName,
  onDone,
  onCancel,
}: {
  email: string
  displayName: string | null
  onDone: () => void
  onCancel: () => void
}) {
  const [code, setCode] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [codeSent, setCodeSent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const sendCode = useMutation({
    mutationFn: () => billingForgotPassword(email),
    onSuccess: () => {
      setCodeSent(true)
      setError(null)
    },
    onError: (err: Error) => setError(err.message),
  })

  // /reset-password 成功会吊销该用户全部旧会话（含当前会话）：改完立即用新密码重登刷新本地会话
  const change = useMutation({
    mutationFn: async () => {
      await billingResetPassword({ email, code, newPassword })
      const result = await billingLogin({ email, password: newPassword })
      return setBillingSession({ sessionId: result.session_id, email, displayName })
    },
    onSuccess: onDone,
    onError: (err: Error) => setError(err.message),
  })

  return (
    <form
      className="grid max-w-sm gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        setError(null)
        if (newPassword !== confirmPassword) {
          setError(i18n.t("billing.errors.passwordMismatch"))
          return
        }
        change.mutate()
      }}
    >
      <p className="text-sm text-muted-foreground">
        {i18n.t("billing.changePassword.description", [email])}
      </p>
      {codeSent && (
        <p className="text-sm text-muted-foreground">{i18n.t("billing.reset.codeSent", [email])}</p>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="billing-changepw-code">{i18n.t("billing.changePassword.code")}</Label>
        <div className="flex gap-2">
          <Input
            id="billing-changepw-code"
            className="min-w-0 flex-1"
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
            required
          />
          <Button
            type="button"
            variant="outline"
            disabled={sendCode.isPending}
            onClick={() => sendCode.mutate()}
          >
            {i18n.t(codeSent ? "billing.reset.resend" : "billing.reset.sendCode")}
          </Button>
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="billing-changepw-password">
          {i18n.t("billing.changePassword.newPassword")}
        </Label>
        <Input
          id="billing-changepw-password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          required
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="billing-changepw-password-confirm">
          {i18n.t("billing.changePassword.confirmPassword")}
        </Label>
        <Input
          id="billing-changepw-password-confirm"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          required
        />
      </div>
      <ErrorText message={error} />
      <Button type="submit" disabled={change.isPending || code.length !== 6}>
        {i18n.t("billing.changePassword.submit")}
      </Button>
      <button
        type="button"
        className="cursor-pointer text-left text-sm text-primary"
        onClick={onCancel}
      >
        {i18n.t("billing.changePassword.cancel")}
      </button>
    </form>
  )
}

function AccountOverview({ session }: { session: BillingSession }) {
  const meQuery = useQuery({
    queryKey: ["billing", "me", session.sessionId],
    queryFn: () => billingMe(session.sessionId),
    retry: false,
    staleTime: 60_000,
  })

  const [changingPassword, setChangingPassword] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const logout = useMutation({
    mutationFn: async () => {
      try {
        await billingLogout(session.sessionId)
      } catch (error) {
        logger.warn("[billing] logout request failed, clearing local session anyway:", error)
      }
      await clearBillingSession()
    },
    meta: { errorDescription: i18n.t("account.logoutError") },
  })

  return (
    <ConfigSection id="billing-account-overview" title={i18n.t("billing.account.title")}>
      <div className="grid max-w-sm gap-2 text-sm">
        <div className="flex justify-between gap-4">
          <span className="text-muted-foreground">{i18n.t("billing.login.email")}</span>
          <span>{meQuery.data?.email ?? session.email}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-muted-foreground">{i18n.t("billing.account.balance")}</span>
          <span className="font-medium">
            {meQuery.isPending ? "…" : (meQuery.data?.balance ?? "—")}
          </span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-muted-foreground">{i18n.t("billing.account.points")}</span>
          <span className="font-medium">
            {meQuery.isPending ? "…" : (formatBalanceAsPoints(meQuery.data?.balance) ?? "—")}
          </span>
        </div>
      </div>
      {changingPassword ? (
        <ChangePasswordForm
          email={meQuery.data?.email ?? session.email}
          displayName={session.displayName}
          onDone={() => {
            setChangingPassword(false)
            setNotice(i18n.t("billing.changePassword.success"))
          }}
          onCancel={() => {
            setChangingPassword(false)
            setNotice(null)
          }}
        />
      ) : (
        <div className="grid max-w-sm gap-3">
          {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
          <p className="text-sm text-muted-foreground">{i18n.t("billing.account.rechargeGuide")}</p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setNotice(null)
                setChangingPassword(true)
              }}
            >
              {i18n.t("billing.account.changePassword")}
            </Button>
            <Button variant="outline" disabled={logout.isPending} onClick={() => logout.mutate()}>
              {i18n.t("account.logout")}
            </Button>
          </div>
        </div>
      )}
    </ConfigSection>
  )
}

const G2_CAPSULE_SMOOTH = 0.32
const G2_CAPSULE_STEPS = 40
const G2_CAPSULE_BORDER_WIDTH = 1
const G2_CAPSULE_FOCUS_OUTSET = 3

// 单峰连续曲率胶囊（无双峰）：κ(u) = κ_max * sin^exp(πu)
export function createSinglePeakG2CapsulePath(
  w: number,
  h: number,
  smooth = G2_CAPSULE_SMOOTH,
  steps = G2_CAPSULE_STEPS,
): string {
  if (w <= 0 || h <= 0 || steps <= 0) return ""
  const exp = smooth * 1.8 // 0 = 正圆半圆, 0.9~1.5 = 柔顺单峰连续曲率
  const kRaw = Array.from({ length: steps + 1 }, (_, i) =>
    exp === 0 ? 1 : Math.sin(Math.PI * (i / steps)) ** exp,
  )
  const cumK = [0]
  for (let i = 1; i <= steps; i++) {
    cumK.push(cumK[i - 1]! + (0.5 * (kRaw[i - 1]! + kRaw[i]!)) / steps)
  }
  const totalK = cumK[steps]!
  const thetas = cumK.map((c) => Math.PI * (1 - c / totalK))
  const xs = [0]
  const ys = [0]
  for (let i = 1; i <= steps; i++) {
    xs.push(xs[i - 1]! + (0.5 * (Math.cos(thetas[i - 1]!) + Math.cos(thetas[i]!))) / steps)
    ys.push(ys[i - 1]! + (0.5 * (Math.sin(thetas[i - 1]!) + Math.sin(thetas[i]!))) / steps)
  }
  const scale = h / ys[steps]!
  const endPts = xs.map((x, i) => ({ x: x * scale, y: ys[i]! * scale }))
  const minX = -Math.min(...endPts.map((pt) => pt.x))
  const p = Math.min(minX, w / 2)
  const sx = p / (minX || 1)

  const left = endPts.map((pt) => ({ x: p + pt.x * sx, y: pt.y }))
  const right = endPts
    .slice()
    .reverse()
    .map((pt) => ({ x: w - p - pt.x * sx, y: pt.y }))
  return [
    `M ${left[0]!.x.toFixed(2)} 0 L ${right[right.length - 1]!.x.toFixed(2)} 0`,
    ...right
      .slice()
      .reverse()
      .slice(1)
      .map((pt) => `L ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`),
    `L ${left[left.length - 1]!.x.toFixed(2)} ${h.toFixed(2)}`,
    ...left
      .slice()
      .reverse()
      .slice(1)
      .map((pt) => `L ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`),
    "Z",
  ].join(" ")
}

function ProjectWebsiteLink() {
  const linkRef = useRef<HTMLAnchorElement>(null)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)

  useLayoutEffect(() => {
    const el = linkRef.current
    if (!el) return undefined

    const updateSize = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      setSize((prev) => {
        if (
          prev &&
          Math.abs(prev.width - rect.width) < 0.01 &&
          Math.abs(prev.height - rect.height) < 0.01
        ) {
          return prev
        }
        return { width: rect.width, height: rect.height }
      })
    }

    updateSize()
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateSize)
      observer.observe(el)
      return () => observer.disconnect()
    }
    return undefined
  }, [])

  const inset = G2_CAPSULE_BORDER_WIDTH / 2
  const capsulePath = size
    ? createSinglePeakG2CapsulePath(
        size.width - inset * 2,
        size.height - inset * 2,
        G2_CAPSULE_SMOOTH,
        G2_CAPSULE_STEPS,
      )
    : ""
  const focusPath = size
    ? createSinglePeakG2CapsulePath(
        size.width + G2_CAPSULE_FOCUS_OUTSET * 2,
        size.height + G2_CAPSULE_FOCUS_OUTSET * 2,
        G2_CAPSULE_SMOOTH,
        G2_CAPSULE_STEPS,
      )
    : ""

  return (
    <a
      ref={linkRef}
      className="group relative inline-flex h-[34px] min-w-[124px] shrink-0 items-center justify-center gap-1.5 border border-transparent px-3 text-xs leading-4 font-medium text-foreground transition-colors hover:text-accent-foreground focus-visible:outline-none"
      href="https://netxmeow.top/meowtabby/"
      target="_blank"
      rel="noopener noreferrer"
    >
      {size && capsulePath && (
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute -inset-px overflow-visible"
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
        >
          <path
            d={capsulePath}
            transform={`translate(${inset} ${inset})`}
            strokeWidth={G2_CAPSULE_BORDER_WIDTH}
            className="fill-background stroke-border drop-shadow-[0_1px_2px_rgb(0_0_0_/_0.05)] transition-colors group-hover:fill-accent group-active:fill-accent/80"
          />
          <path
            d={focusPath}
            transform={`translate(${-G2_CAPSULE_FOCUS_OUTSET} ${-G2_CAPSULE_FOCUS_OUTSET})`}
            fill="none"
            strokeWidth={2}
            className="stroke-ring opacity-0 transition-opacity group-focus-visible:opacity-100"
          />
        </svg>
      )}
      <span className="relative z-10 inline-flex items-center gap-1.5">
        <img src={meowLogo} alt="" className="size-4 shrink-0" />
        <span>{i18n.t("popup.more.projectWebsite")}</span>
        <IconArrowUpRight
          aria-hidden="true"
          className="size-3.5 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground"
        />
      </span>
    </a>
  )
}

export function AccountPage() {
  const { session, sessionLoading } = useBillingSession()

  if (sessionLoading) {
    return null
  }

  const accountTitle = i18n.t(session ? "billing.account.infoTitle" : "options.account.title")

  return (
    <PageLayout
      title={
        <span className="flex flex-wrap items-center justify-between gap-4">
          <span>{accountTitle}</span>
          <ProjectWebsiteLink />
        </span>
      }
      description={
        <span className="whitespace-pre-line">{i18n.t("options.account.description")}</span>
      }
    >
      {session ? (
        <AccountOverview session={session} />
      ) : (
        <div>
          <a
            className={cn(buttonVariants(), "bg-[#A67127] text-white hover:bg-[#A67127]/90")}
            href={BILLING_LOGIN_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            {i18n.t("account.login")}
            <IconArrowUpRight aria-hidden="true" />
          </a>
        </div>
      )}
    </PageLayout>
  )
}
