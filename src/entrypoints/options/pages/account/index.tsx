import type { BillingSession } from "@/utils/billing/types"
import { IconArrowUpRight } from "@tabler/icons-react"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import meowLogo from "@/assets/icons/meowtabby.png?url&no-inline"
import { Badge } from "@/components/ui/base-ui/badge"
import { Button, buttonVariants } from "@/components/ui/base-ui/button"
import { Input } from "@/components/ui/base-ui/input"
import { Label } from "@/components/ui/base-ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/base-ui/popover"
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

function squirclePath(w: number, h: number, r: number, n = 3.8, steps = 18, inset = 0): string {
  const W = w - inset * 2
  const H = h - inset * 2
  const R = Math.min(r, W / 2, H / 2)
  const exp = 2 / n
  const pts: string[] = []
  const corner = (cx: number, cy: number, a0: number, a1: number) => {
    for (let i = 0; i <= steps; i++) {
      const t = a0 + ((a1 - a0) * i) / steps
      const ct = Math.cos(t)
      const st = Math.sin(t)
      const x = cx + Math.sign(ct) * Math.pow(Math.abs(ct), exp) * R
      const y = cy + Math.sign(st) * Math.pow(Math.abs(st), exp) * R
      pts.push(`${x.toFixed(2)},${y.toFixed(2)}`)
    }
  }
  corner(inset + W - R, inset + R, -Math.PI / 2, 0)
  corner(inset + W - R, inset + H - R, 0, Math.PI / 2)
  corner(inset + R, inset + H - R, Math.PI / 2, Math.PI)
  corner(inset + R, inset + R, Math.PI, (3 * Math.PI) / 2)
  return `M ${pts[0]} L ${pts.slice(1).join(" L ")} Z`
}

function SquircleCard({
  children,
  className,
  radius = 28,
}: {
  children: React.ReactNode
  className?: string
  radius?: number
}) {
  const cardRef = useRef<HTMLDivElement>(null)
  const [geometry, setGeometry] = useState<{
    width: number
    height: number
    clip: string
    stroke: string
  } | null>(null)

  useEffect(() => {
    const node = cardRef.current
    if (!node) return undefined

    const sync = () => {
      const rect = node.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const clip = squirclePath(rect.width, rect.height, radius, 3.8, 18, 0)
      const stroke = squirclePath(rect.width, rect.height, radius - 0.5, 3.8, 18, 0.5)
      setGeometry({ width: rect.width, height: rect.height, clip, stroke })
    }

    sync()
    if (typeof ResizeObserver === "undefined") return undefined
    const observer = new ResizeObserver(sync)
    observer.observe(node)
    return () => observer.disconnect()
  }, [radius])

  return (
    <div className={cn("relative [filter:drop-shadow(0_1px_2px_rgba(0,0,0,0.04))]", className)}>
      <div
        ref={cardRef}
        className={cn(
          "relative overflow-hidden bg-card text-card-foreground",
          !geometry &&
            "rounded-[26px] border border-[rgba(166,113,39,0.24)] dark:border-[rgba(217,155,67,0.32)]",
        )}
        style={
          geometry
            ? {
                clipPath: `path('${geometry.clip}')`,
                WebkitClipPath: `path('${geometry.clip}')`,
              }
            : undefined
        }
      >
        {children}
      </div>
      {geometry && (
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${geometry.width} ${geometry.height}`}
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
        >
          <path
            d={geometry.stroke}
            fill="none"
            strokeWidth={1}
            className="stroke-[rgba(166,113,39,0.24)] dark:stroke-[rgba(217,155,67,0.32)]"
          />
        </svg>
      )}
    </div>
  )
}

function formatCashYuan(value: string | number | null | undefined): string | undefined {
  if (value === null || value === undefined || value === "") return undefined
  const numeric = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(numeric)) return undefined
  const rounded = Math.round(numeric * 100) / 100
  const normalized = Object.is(rounded, -0) ? 0 : rounded
  return normalized.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function formatPointsWithCommas(value: string | number | null | undefined): string | undefined {
  const raw = formatBalanceAsPoints(value)
  if (raw === undefined) return undefined
  const [intPart, decPart] = raw.split(".")
  const sign = intPart!.startsWith("-") ? "-" : ""
  const digits = sign ? intPart!.slice(1) : intPart!
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  return decPart !== undefined ? `${sign}${grouped}.${decPart}` : `${sign}${grouped}`
}

function PointsRulesInfo() {
  const [open, setOpen] = useState(false)
  const pinnedRef = useRef(false)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }

  useEffect(() => clearCloseTimer, [])

  const handleHoverEnter = () => {
    clearCloseTimer()
    setOpen(true)
  }

  const handleHoverLeave = () => {
    if (pinnedRef.current) return
    clearCloseTimer()
    closeTimerRef.current = setTimeout(() => {
      if (!pinnedRef.current) {
        setOpen(false)
      }
    }, 80)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen, details) => {
        clearCloseTimer()
        if (details.reason === "trigger-press") {
          const nextPinned = !pinnedRef.current
          pinnedRef.current = nextPinned
          setOpen(nextPinned)
          return
        }
        if (!nextOpen) {
          pinnedRef.current = false
          setOpen(false)
          return
        }
        setOpen(nextOpen)
      }}
    >
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={i18n.t("billing.account.rulesAriaLabel")}
            onMouseEnter={handleHoverEnter}
            onMouseLeave={handleHoverLeave}
            className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full border border-muted-foreground bg-transparent p-0 text-[10px] leading-none font-semibold text-muted-foreground transition-colors hover:border-[#A67127] hover:bg-[rgba(166,113,39,0.10)] hover:text-[#A67127] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-expanded:border-[#A67127] aria-expanded:bg-[rgba(166,113,39,0.10)] aria-expanded:text-[#A67127] dark:hover:border-[#D99B43] dark:hover:bg-[rgba(217,155,67,0.16)] dark:hover:text-[#D99B43] dark:aria-expanded:border-[#D99B43] dark:aria-expanded:bg-[rgba(217,155,67,0.16)] dark:aria-expanded:text-[#D99B43]"
          >
            i
          </button>
        }
      />
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={8}
        onMouseEnter={handleHoverEnter}
        onMouseLeave={handleHoverLeave}
        className="w-[min(330px,calc(100vw-2rem))] gap-0 rounded-xl border border-border bg-popover px-3.5 py-3 text-xs leading-[1.55] text-popover-foreground shadow-[0_10px_28px_rgba(0,0,0,0.12),0_2px_6px_rgba(0,0,0,0.06)] ring-0"
      >
        <p className="mb-1.5 font-semibold text-popover-foreground">
          {i18n.t("billing.account.rulesFormula")}
        </p>
        <ul className="m-0 list-disc space-y-1 pl-4 text-muted-foreground">
          <li>{i18n.t("billing.account.rulesGiftComposition")}</li>
          <li>{i18n.t("billing.account.rulesDeductionOrder")}</li>
          <li>{i18n.t("billing.account.rulesRefundPolicy")}</li>
        </ul>
      </PopoverContent>
    </Popover>
  )
}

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

  const me = meQuery.data
  const totalPoints = formatPointsWithCommas(me?.balance)
  const cashBalance = me ? (me.cash_balance ?? me.balance) : undefined
  const cashYuanText = formatCashYuan(cashBalance)
  const cashPoints = formatPointsWithCommas(cashBalance)
  const cashBalanceNum =
    cashBalance !== undefined && cashBalance !== "" ? Number(cashBalance) : Number.NaN
  const hasDebt = Boolean(me?.has_debt) || (Number.isFinite(cashBalanceNum) && cashBalanceNum < 0)
  const giftBalance = me ? (me.gift_balance ?? 0) : undefined
  const giftPoints = formatPointsWithCommas(giftBalance)
  const giftExpiring30d = me?.gift_expiring_30d
  const giftExpiring30dNum =
    giftExpiring30d !== undefined && giftExpiring30d !== null && giftExpiring30d !== ""
      ? Number(giftExpiring30d)
      : 0
  const expiringSoonPoints =
    Number.isFinite(giftExpiring30dNum) && giftExpiring30dNum > 0
      ? formatPointsWithCommas(giftExpiring30d)
      : undefined
  const showExpiringSoon =
    !meQuery.isPending && expiringSoonPoints !== undefined && expiringSoonPoints !== "0"

  return (
    <ConfigSection
      id="billing-account-overview"
      title={i18n.t("billing.account.title")}
      titleClassName="hidden"
      contentClassName="gap-4"
    >
      <SquircleCard className="max-w-2xl">
        <div className="bg-[linear-gradient(135deg,rgba(166,113,39,0.10),transparent_65%)] px-6.5 pt-5.5 pb-4.5 dark:bg-[linear-gradient(135deg,rgba(217,155,67,0.16),transparent_65%)]">
          <div className="flex min-h-[22px] items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
            <span>{i18n.t("billing.account.totalBalance")}</span>
            <PointsRulesInfo />
            {!meQuery.isPending && hasDebt && (
              <Badge variant="destructive" size="sm">
                {i18n.t("billing.account.debtBadge")}
              </Badge>
            )}
          </div>
          <div className="mt-1.5 text-[38px] leading-[1.08] font-bold tracking-[-0.025em] text-card-foreground tabular-nums">
            {meQuery.isPending ? "…" : (totalPoints ?? "—")}
          </div>
          <p
            aria-hidden={!showExpiringSoon}
            className={cn(
              "mt-2 min-h-[18px] text-xs leading-[18px] font-medium text-amber-700 dark:text-amber-400",
              !showExpiringSoon && "invisible",
            )}
          >
            {showExpiringSoon ? (
              <>
                {i18n.t("billing.account.giftExpiringPrefix")}
                <strong className="font-semibold tabular-nums">
                  {i18n.t("billing.account.giftExpiringHighlight", [expiringSoonPoints])}
                </strong>
                {i18n.t("billing.account.giftExpiringSuffix")}
              </>
            ) : (
              "\u00A0"
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 border-t border-border px-6.5 py-5 sm:grid-cols-3">
          <div>
            <div className="text-[13px] leading-[1.35] font-medium text-card-foreground/90">
              {i18n.t("billing.account.cashBalance")}
            </div>
            <div className="mt-0.5 text-[11px] leading-[1.35] font-normal text-muted-foreground/85">
              {i18n.t("billing.account.cashBalanceUnit")}
            </div>
            <div className="mt-2.5 text-[22px] leading-[1.15] font-semibold tracking-[-0.01em] text-card-foreground tabular-nums">
              {meQuery.isPending ? "…" : (cashYuanText ?? "—")}
            </div>
          </div>

          <div>
            <div className="text-[13px] leading-[1.35] font-medium text-card-foreground/90">
              {i18n.t("billing.account.cashPoints")}
            </div>
            <div className="mt-0.5 text-[11px] leading-[1.35] font-normal text-muted-foreground/85">
              {i18n.t("billing.account.cashPointsRate")}
            </div>
            <div className="mt-2.5 text-[22px] leading-[1.15] font-semibold tracking-[-0.01em] text-card-foreground tabular-nums">
              {meQuery.isPending ? "…" : (cashPoints ?? "—")}
            </div>
          </div>

          <div>
            <div className="text-[13px] leading-[1.35] font-medium text-card-foreground/90">
              {i18n.t("billing.account.giftPoints")}
            </div>
            <div className="mt-0.5 text-[11px] leading-[1.35] font-normal text-muted-foreground/85">
              {i18n.t("billing.account.giftPointsSub")}
            </div>
            <div className="mt-2.5 text-[22px] leading-[1.15] font-semibold tracking-[-0.01em] text-card-foreground tabular-nums">
              {meQuery.isPending ? "…" : (giftPoints ?? "—")}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border px-6.5 py-3 text-xs">
          <div className="min-w-0 truncate">
            <span className="text-muted-foreground">{i18n.t("billing.account.emailPrefix")}</span>
            <span className="font-medium text-card-foreground">{me?.email ?? session.email}</span>
          </div>
          <div className="inline-flex shrink-0 items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setNotice(null)
                setChangingPassword(true)
              }}
            >
              {i18n.t("billing.account.changePassword")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={logout.isPending}
              onClick={() => logout.mutate()}
            >
              {i18n.t("account.logout")}
            </Button>
          </div>
        </div>
      </SquircleCard>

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
        <div className="grid max-w-2xl gap-2">
          {notice && <p className="text-xs text-muted-foreground">{notice}</p>}
          <p className="text-xs text-muted-foreground">{i18n.t("billing.account.rechargeGuide")}</p>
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
