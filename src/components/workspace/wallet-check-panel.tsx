"use client"

import { useEffect, useEffectEvent, useId, useState } from "react"
import {
    loadBankBalances,
    loadWalletConnection,
} from "@/lib/enable-banking/client"
import { toast } from "sonner"
import Link from "next/link"
import {
    sameAccount,
    type WalletBankSummary,
} from "@/lib/enable-banking/balances"
import {
    finishWalletCheck,
    updateBankLink,
} from "@/app/dashboard/accounts/[id]/wallets/check-actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { compareWalletBalance, formatWalletMoney } from "@/lib/wallet-input"
import { useWalletCheck, type BankSelection } from "./wallet-check-provider"
import type { CheckWallet } from "./wallet-check-controls"

export function WalletCheckPanel({
    accountId,
    bankingEnabled,
    wallets,
    refreshing,
    refresh,
}: {
    accountId: string
    bankingEnabled: boolean
    wallets: CheckWallet[]
    refreshing: boolean
    refresh: () => Promise<unknown>
}) {
    const { draft, setDraft } = useWalletCheck()
    const wallet = wallets.find((item) => item.id === draft?.walletId)
    const bankUser =
        bankingEnabled && wallet?.type === "BANK" ? draft?.userId : undefined
    const walletId = draft?.walletId
    // Never carry a bank-supplied amount over to a manual check.
    useEffect(() => {
        if (draft?.bank && !bankUser) {
            setDraft((current) =>
                current === draft
                    ? {
                          userId: draft.userId,
                          walletId: draft.walletId,
                          amount: "",
                          paused: false,
                      }
                    : current
            )
        }
    }, [bankUser, draft, setDraft])
    const [summary, setSummary] = useState<
        (WalletBankSummary & { userId: string; walletId: string }) | null
    >(null)
    const connection =
        summary && summary.userId === bankUser && summary.walletId === walletId
            ? summary
            : null
    const [reading, setReading] = useState(false)
    const handleSummary = useEffectEvent(
        (value: WalletBankSummary | null, signal: AbortSignal) => {
            if (!draft || !wallet || !bankUser) return
            setSummary(
                value
                    ? { ...value, userId: bankUser, walletId: draft.walletId }
                    : null
            )
            if (
                !draft.autoRead ||
                draft.amount ||
                draft.bank ||
                draft.paused ||
                !value ||
                value.expired ||
                value.linked === null
            )
                return
            const item = value.accounts.find((account) =>
                sameAccount(account, value.linked)
            )
            if (item) void readBank({ ...item, mode: value.mode }, signal)
        }
    )
    useEffect(() => {
        if (!bankUser || !walletId) return
        const controller = new AbortController()
        loadWalletConnection(bankUser, walletId, controller.signal)
            .then((value) => {
                if (!controller.signal.aborted)
                    handleSummary(value ?? null, controller.signal)
            })
            .catch(() => {
                if (!controller.signal.aborted) setSummary(null)
            })
        return () => controller.abort()
    }, [bankUser, walletId])
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState("")
    const id = useId()
    if (!draft || (draft.bank && !bankUser)) return null
    if (!wallet)
        return (
            <div
                role="status"
                className="flex items-center justify-between gap-2 text-sm"
            >
                This wallet is unavailable.
                <Button variant="outline" onClick={() => setDraft(null)}>
                    Dismiss
                </Button>
            </div>
        )

    const { currency, balance, type } = wallet
    const bank = draft.bank
    const linked = connection?.accounts.find((item) =>
        sameAccount(item, connection.linked)
    )
    const currentBank = connection?.accounts.some((item) =>
        sameAccount(item, bank)
    )
    const label = bank
        ? bank.mode === "live"
            ? "Bank · available"
            : "Mock bank · available"
        : type === "BANK"
          ? "Bank’s available balance"
          : type === "CASH"
            ? "Cash counted"
            : "Actual balance"
    const wrongWallet = bank && (bank.currency !== currency || type !== "BANK")
    const comparison = wrongWallet
        ? null
        : compareWalletBalance(balance, draft.amount)
    const matched = comparison?.direction === "matched"
    const invalid = !comparison && draft.amount !== ""
    const canFinish =
        matched &&
        !draft.paused &&
        !refreshing &&
        !saving &&
        !reading &&
        (!bank || (connection && !connection.expired && currentBank))

    let status = ""
    if (reading) status = "Reading available balance…"
    else if (draft.paused)
        status = bank
            ? "Refresh the available balance."
            : "Confirm the amount to continue."
    else if (refreshing) status = "Updating balance…"
    else if (matched) status = "Balances match"
    else if (comparison) {
        const gap = formatWalletMoney(comparison.difference, currency)
        status = `App is ${gap} ${comparison.direction}`
    }

    async function readBank(source: BankSelection, signal?: AbortSignal) {
        if (!draft || !bankUser) return
        setReading(true)
        setError("")
        try {
            const result = await loadBankBalances(draft.userId, {
                account: source.account,
                revision: source.revision,
            }).catch(() => null)
            if (signal?.aborted) return
            const available = result?.available
            if (!available || available.currency !== currency) {
                if (draft.bank)
                    setDraft((current) =>
                        current === draft ? { ...draft, paused: true } : current
                    )
                setError(
                    !result
                        ? "Couldn’t read the bank balance. Check your connection in Settings."
                        : !available
                          ? "Couldn’t identify a single available balance. Enter the amount shown in your bank app manually."
                          : `The bank returned ${available.currency}. Choose a ${currency} account.`
                )
                return
            }
            setDraft((current) =>
                current === draft
                    ? {
                          ...draft,
                          amount: available.amount,
                          autoRead: false,
                          paused: false,
                          bank: {
                              ...source,
                              type: available.type,
                              currency,
                              date: available.date,
                          },
                      }
                    : current
            )
        } finally {
            setReading(false)
        }
    }

    async function linkAccount(account: number | null) {
        if (!draft || !connection) return
        const revision =
            account === null ? connection.linkRevision : draft.bank?.revision
        if (!revision) return
        setSaving(true)
        setError("")
        try {
            const saved = await updateBankLink(
                accountId,
                draft.walletId,
                draft.userId,
                revision,
                account
            )
            if (!saved) {
                setError(
                    "Couldn’t update the link. Check the currency and reconnect in Settings if needed."
                )
                return
            }
            setSummary({
                ...connection,
                linked: account === null ? null : { account, revision },
                linkRevision: account === null ? null : revision,
            })
            if (account === null && draft.bank)
                setDraft((current) =>
                    current === draft
                        ? {
                              ...draft,
                              bank: undefined,
                              amount: "",
                              paused: false,
                              autoRead: false,
                          }
                        : current
                )
            toast.success(
                account === null
                    ? "Wallet unlinked."
                    : "Linked. Future checks will read the available balance."
            )
        } catch {
            setError("Couldn’t update the bank link. Try again.")
        } finally {
            setSaving(false)
        }
    }

    async function finish() {
        if (!canFinish || !draft || !comparison) return
        setSaving(true)
        setError("")
        try {
            const result = await finishWalletCheck(
                accountId,
                draft.walletId,
                draft.userId,
                currency,
                comparison.amount,
                bank && { account: bank.account, revision: bank.revision }
            )
            if (result === "saved") {
                setDraft((current) =>
                    current?.walletId === draft.walletId ? null : current
                )
                toast.success("Balances matched. Check saved.")
            } else if (
                result === "bank-changed" ||
                result === "bank-unavailable"
            ) {
                setDraft((current) =>
                    current === draft ? { ...draft, paused: true } : current
                )
                setError(
                    result === "bank-changed"
                        ? "The bank’s available balance changed. Refresh and review it."
                        : "Couldn’t verify the available balance. Check your connection and try again."
                )
            } else {
                setError(
                    result === "changed"
                        ? "The CentScope balance changed. Review the updated amount."
                        : "This wallet is unavailable. Refresh and try again."
                )
                await refresh()
            }
        } catch {
            setError(
                "Couldn’t save the check. Refresh your balance and try again."
            )
        } finally {
            setSaving(false)
        }
    }

    return (
        <section
            id="wallet-check"
            aria-labelledby={id + "-title"}
            className="grid min-w-0 scroll-mt-24 gap-3 rounded-2xl border bg-card p-4 text-sm"
        >
            <div className="flex items-center justify-between gap-3">
                <h2 id={id + "-title"} className="font-semibold wrap-anywhere">
                    Check balance · {wallet.name}
                </h2>
                <Button
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onClick={() => {
                        setError("")
                        setDraft(null)
                    }}
                >
                    Cancel
                </Button>
            </div>
            {type === "BANK" && (bank || connection) && (
                <div className="grid gap-2 rounded-xl bg-muted/50 p-3">
                    {connection?.expired ||
                    (bank && connection && !currentBank) ? (
                        <p>
                            Access changed or expired.{" "}
                            <Link
                                className="underline"
                                href="/settings/security"
                            >
                                Review your connection
                            </Link>{" "}
                            or enter the balance manually.
                        </p>
                    ) : (
                        <>
                            {connection?.linkRevision && !linked && (
                                <p>
                                    We couldn’t verify the previous account.
                                    Choose an account to link again.
                                </p>
                            )}
                            {linked && (
                                <p className="font-medium">
                                    Linked to {linked.label}
                                </p>
                            )}
                            {bank && (
                                <p className="text-xs text-muted-foreground">
                                    {bank.label} · {bank.type}
                                    {bank.date && ` · ${bank.date}`}
                                </p>
                            )}
                            <div className="flex flex-wrap gap-2">
                                {bank && (
                                    <Button
                                        disabled={reading || saving}
                                        variant="outline"
                                        onClick={() => readBank(bank)}
                                    >
                                        Refresh available balance
                                    </Button>
                                )}
                                {connection?.accounts.map((item) => {
                                    if (
                                        sameAccount(bank, item) ||
                                        (item.currency &&
                                            item.currency !== currency)
                                    )
                                        return null
                                    return (
                                        <Button
                                            key={
                                                item.revision +
                                                ":" +
                                                item.account
                                            }
                                            disabled={reading || saving}
                                            variant="outline"
                                            onClick={() =>
                                                readBank({
                                                    ...item,
                                                    mode: connection.mode,
                                                })
                                            }
                                        >
                                            Use {item.label}
                                        </Button>
                                    )
                                })}
                                {bank &&
                                    connection &&
                                    !sameAccount(bank, connection.linked) && (
                                        <Button
                                            disabled={
                                                saving ||
                                                reading ||
                                                draft.paused ||
                                                wrongWallet
                                            }
                                            onClick={() =>
                                                linkAccount(bank.account)
                                            }
                                        >
                                            {!connection.linkRevision
                                                ? "Link to this wallet"
                                                : "Change linked account"}
                                        </Button>
                                    )}
                            </div>
                            {bank &&
                                connection &&
                                !sameAccount(bank, connection.linked) && (
                                    <p className="text-xs text-muted-foreground">
                                        Link this account to load its available
                                        balance automatically on future checks.
                                        Only you can see the link.
                                    </p>
                                )}
                        </>
                    )}
                    <div className="flex flex-wrap gap-3">
                        {bank && (
                            <Button
                                variant="link"
                                className="px-0"
                                disabled={saving || reading}
                                onClick={() => {
                                    setError("")
                                    setDraft({
                                        ...draft,
                                        bank: undefined,
                                        amount: "",
                                        paused: false,
                                        autoRead: false,
                                    })
                                }}
                            >
                                Enter manually
                            </Button>
                        )}
                        {connection && connection.linkRevision && (
                            <Button
                                variant="link"
                                className="px-0"
                                disabled={saving || reading}
                                onClick={() => linkAccount(null)}
                            >
                                Unlink wallet
                            </Button>
                        )}
                    </div>
                </div>
            )}
            <div className="grid min-w-0 items-center gap-3 sm:grid-cols-3">
                <div className="min-w-0">
                    <label htmlFor={id} className="text-xs font-medium">
                        {label} ({currency})
                    </label>
                    <Input
                        id={id}
                        inputMode="decimal"
                        autoComplete="off"
                        disabled={saving || reading}
                        readOnly={!!bank}
                        value={draft.amount}
                        maxLength={20}
                        placeholder="0.00"
                        className="mt-1 h-11 tabular-nums"
                        aria-invalid={invalid}
                        aria-describedby={id + "-hint"}
                        onChange={(event) => {
                            setError("")
                            setDraft({
                                ...draft,
                                amount: event.target.value,
                                autoRead: false,
                                paused: false,
                            })
                        }}
                    />
                </div>
                <div className="min-w-0 wrap-anywhere">
                    <p className="text-xs text-muted-foreground">
                        App balance · posted, all dates
                    </p>
                    <p className="font-medium tabular-nums">
                        {formatWalletMoney(balance, currency)}
                    </p>
                    <p
                        role="status"
                        className="mt-1 font-medium text-primary tabular-nums"
                    >
                        {status}
                    </p>
                </div>
                {draft.paused && !bank ? (
                    <Button
                        disabled={saving || reading || !comparison}
                        className="h-11 sm:justify-self-end"
                        onClick={() => setDraft({ ...draft, paused: false })}
                    >
                        Confirm amount
                    </Button>
                ) : (
                    <Button
                        disabled={!canFinish}
                        className="h-11 sm:justify-self-end"
                        onClick={finish}
                    >
                        {saving ? "Saving…" : "Finish check"}
                    </Button>
                )}
            </div>
            <p id={id + "-hint"} className="text-xs text-muted-foreground">
                {wrongWallet
                    ? "Wallet details changed. Start a new check."
                    : bank
                      ? draft.paused
                          ? "Refresh the bank balance before continuing."
                          : bank.mode === "live"
                            ? "Your bank may already deduct pending card payments. Finishing rechecks the available balance."
                            : "Finishing this sandbox check updates Last checked on this wallet."
                      : invalid
                        ? "Enter a number with up to 16 digits and two decimal places."
                        : draft.paused
                          ? "You’ve been away for 15 minutes or more. Check the amount again or enter a new one."
                          : type === "BANK"
                            ? "Enter the available balance shown in your bank app. It may already include pending card holds."
                            : "Only posted transactions count toward the app balance."}
            </p>
            {error && (
                <p role="alert" className="text-destructive">
                    {error}
                </p>
            )}
        </section>
    )
}
