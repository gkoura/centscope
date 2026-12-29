"use client"

import { useLayoutEffect, useRef, useState } from "react"
import { Check, Pencil, RefreshCw, X } from "lucide-react"
import Link from "next/link"
import {
    finishWalletCheck,
    updateBankLink,
} from "@/app/dashboard/accounts/[id]/wallets/check-actions"
import {
    sameAccount,
    type BankSource,
    type WalletBankSummary,
} from "@/lib/enable-banking/balances"
import {
    loadBankBalances,
    loadWalletConnection,
} from "@/lib/enable-banking/client"
import {
    compareWalletBalance,
    formatWalletDifference,
    formatWalletMoney,
} from "@/lib/wallet-input"
import { LastWalletCheck, type CheckWallet } from "./wallet-check-controls"
import { useWorkspaceScope } from "./workspace-cache-provider"

type Preview =
    | { kind: "loading" }
    | { kind: "choose"; connection: WalletBankSummary }
    | { kind: "error"; message: string }
    | { kind: "manual"; amount: string; connect?: string; stale?: boolean }
    | { kind: "bank"; amount: string; source: BankSource; label: string }

const iconButton =
    "inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-current/15 focus-visible:outline-2 disabled:cursor-wait"
const action =
    "min-h-8 cursor-pointer text-left font-medium underline underline-offset-4 disabled:opacity-70"

export function OverviewWalletBalance({
    wallet,
    bankingEnabled,
    accountId,
    refresh,
}: {
    wallet: CheckWallet
    bankingEnabled: boolean
    accountId: string
    refresh: () => Promise<unknown>
}) {
    const { userId } = useWorkspaceScope()
    const { id, currency, type, balance, name } = wallet
    const bankCheck = bankingEnabled && type === "BANK"
    const [preview, setPreview] = useState<Preview | null>(null)
    const [saving, setSaving] = useState(false)
    const request = useRef<AbortController | null>(null)
    const trigger = useRef<HTMLButtonElement>(null)
    const loading = preview?.kind === "loading"
    const amount = preview && "amount" in preview ? preview.amount : ""
    const stale = preview?.kind === "manual" && preview.stale
    const comparison = stale ? null : compareWalletBalance(balance, amount)
    const matched = comparison?.direction === "matched"

    function clear() {
        request.current?.abort()
        setPreview(null)
    }

    // Next can keep the overview mounted while navigating. Never restore an
    // old bank difference on return, or let a late response reopen it.
    useLayoutEffect(() => {
        function hide() {
            if (document.hidden) clear()
        }
        document.addEventListener("visibilitychange", hide)
        window.addEventListener("pagehide", clear)
        return () => {
            document.removeEventListener("visibilitychange", hide)
            window.removeEventListener("pagehide", clear)
            clear()
        }
    }, [userId])

    async function read(
        signal: AbortSignal,
        selection?: BankSource
    ): Promise<Preview> {
        const connection = await loadWalletConnection(userId, id, signal)
        if (!connection || connection.expired)
            return {
                kind: "manual",
                amount: "",
                connect:
                    connection === null
                        ? "Connect bank"
                        : connection?.expired
                          ? "Reconnect bank"
                          : undefined,
            }
        const selected = connection.accounts.find((item) =>
            sameAccount(item, selection ?? connection.linked)
        )
        if (
            !selected ||
            (selected.currency && selected.currency !== currency)
        ) {
            if (
                !connection.accounts.some(
                    (item) => !item.currency || item.currency === currency
                )
            )
                return {
                    kind: "error",
                    message: `No connected account in ${currency}.`,
                }
            return { kind: "choose", connection }
        }
        const { account, revision, label } = selected
        const source = { account, revision }
        const result = await loadBankBalances(userId, source, signal)
        if (!result)
            return {
                kind: "error",
                message: "Bank unavailable. Retry or check Settings.",
            }
        if (!result.available || result.available.currency !== currency)
            return {
                kind: "error",
                message: `No available ${currency} balance. Try again or check Settings.`,
            }
        if (selection) {
            signal.throwIfAborted()
            const saved = await updateBankLink(
                accountId,
                id,
                userId,
                revision,
                selection.account
            )
            if (!saved)
                return {
                    kind: "error",
                    message: "Couldn’t link this account. Try again.",
                }
        }
        return {
            kind: "bank",
            source,
            amount: result.available.amount,
            label,
        }
    }

    async function compare(selection?: BankSource) {
        request.current?.abort()
        const controller = new AbortController()
        request.current = controller
        if (!bankCheck) {
            setPreview({ kind: "manual", amount: "" })
            // Open the keypad during the tap while the ledger refreshes.
            try {
                await refresh()
            } catch {
                if (!controller.signal.aborted)
                    setPreview((current) =>
                        current?.kind === "manual"
                            ? { ...current, stale: true }
                            : current
                    )
            }
            return
        }
        setPreview({ kind: "loading" })
        try {
            const [next] = await Promise.all([
                read(controller.signal, selection),
                refresh(),
            ])
            if (!controller.signal.aborted) setPreview(next)
        } catch {
            if (!controller.signal.aborted) {
                controller.abort()
                setPreview({
                    kind: "error",
                    message: "Couldn’t refresh balances. Try again.",
                })
            }
        }
    }

    async function save() {
        if (!matched || !comparison || !preview) return
        setSaving(true)
        try {
            const result = await finishWalletCheck(
                accountId,
                id,
                userId,
                currency,
                comparison.amount,
                preview.kind === "bank" ? preview.source : undefined
            )
            if (result === "saved") {
                clear()
                trigger.current?.focus()
                return
            }
        } catch {
            // A saved check requires a fresh, server-verified match.
        } finally {
            setSaving(false)
        }
        setPreview((current) =>
            current === preview
                ? {
                      kind: "error",
                      message: "Match not confirmed. Refresh to compare again.",
                  }
                : current
        )
    }

    const title = bankCheck
        ? `Compare ${name} with CentScope`
        : `Enter ${name} balance manually`
    return (
        <>
            <dd className="mt-1 flex min-w-0 items-center gap-2 text-base font-medium tabular-nums">
                <span className="wrap-anywhere">
                    {formatWalletMoney(balance, currency)}
                </span>
                <button
                    type="button"
                    ref={trigger}
                    title={title}
                    aria-label={title}
                    disabled={loading || saving}
                    className={iconButton + " bg-current/10"}
                    onClick={() => void compare()}
                >
                    {bankCheck ? (
                        <RefreshCw
                            aria-hidden
                            className={
                                loading
                                    ? "size-4 motion-safe:animate-spin"
                                    : "size-4"
                            }
                        />
                    ) : (
                        <Pencil aria-hidden className="size-4" />
                    )}
                </button>
            </dd>
            <dd className="col-span-full min-w-0 text-xs">
                <div className="flex flex-col items-start text-left">
                    <div className="w-full">
                        {preview && (
                            <div className="flex min-h-8 items-center justify-between gap-1">
                                <div
                                    role="status"
                                    className="min-w-0 flex-1 wrap-anywhere"
                                >
                                    {loading && "Comparing…"}
                                    {preview.kind === "error" &&
                                        preview.message}
                                    {preview.kind === "choose" &&
                                        "Link an account to compare"}
                                    {preview.kind === "manual" &&
                                        !comparison &&
                                        (stale
                                            ? "Couldn’t refresh the wallet. Try again."
                                            : amount
                                              ? "Enter a valid amount"
                                              : "Enter actual balance")}
                                    {comparison && (
                                        <span
                                            className="inline-flex flex-wrap items-center gap-x-1.5 rounded-lg bg-current/10 px-2 py-1 font-medium tabular-nums"
                                            title={
                                                preview.kind === "bank"
                                                    ? preview.label +
                                                      " available minus CentScope"
                                                    : "Actual balance minus CentScope"
                                            }
                                        >
                                            {matched && (
                                                <Check
                                                    className="size-3.5"
                                                    aria-hidden
                                                />
                                            )}
                                            {matched
                                                ? "Matched"
                                                : preview.kind === "bank"
                                                  ? "Bank"
                                                  : "Actual"}
                                            <strong>
                                                {formatWalletDifference(
                                                    comparison,
                                                    currency
                                                )}
                                            </strong>
                                        </span>
                                    )}
                                </div>
                                <button
                                    className={iconButton}
                                    type="button"
                                    aria-label={`Dismiss comparison for ${name}`}
                                    disabled={saving}
                                    onClick={() => {
                                        clear()
                                        trigger.current?.focus()
                                    }}
                                >
                                    <X className="size-4" aria-hidden />
                                </button>
                            </div>
                        )}
                    </div>
                    {preview?.kind === "choose" &&
                        preview.connection.accounts.map(
                            ({
                                label,
                                account,
                                revision,
                                currency: bankCurrency,
                            }) => {
                                if (bankCurrency && bankCurrency !== currency)
                                    return null
                                return (
                                    <button
                                        type="button"
                                        className={action}
                                        key={revision + ":" + account}
                                        onClick={() =>
                                            void compare({ account, revision })
                                        }
                                    >
                                        Link {label}
                                    </button>
                                )
                            }
                        )}
                    {(preview?.kind === "choose" ||
                        preview?.kind === "error") && (
                        <button
                            className={action}
                            type="button"
                            onClick={() =>
                                setPreview({ kind: "manual", amount: "" })
                            }
                        >
                            Enter manually
                        </button>
                    )}
                    {preview?.kind === "manual" && (
                        <>
                            {preview.connect && (
                                <Link
                                    className={action}
                                    href="/settings/security#connected-banks"
                                >
                                    {preview.connect}
                                </Link>
                            )}
                            <input
                                type="text"
                                inputMode="decimal"
                                autoComplete="off"
                                autoFocus
                                className="my-1 h-9 w-full max-w-48 min-w-0 rounded-md border border-current/50 px-2 text-base tabular-nums"
                                aria-label={`Actual ${name} balance in ${currency}`}
                                placeholder={`0.00 ${currency}`}
                                value={amount}
                                disabled={saving}
                                onChange={(event) =>
                                    setPreview({
                                        ...preview,
                                        amount: event.target.value,
                                    })
                                }
                            />
                        </>
                    )}
                    {matched && (
                        <button
                            type="button"
                            className={action}
                            onClick={save}
                            disabled={saving}
                        >
                            {saving ? "Saving…" : "Save match"}
                        </button>
                    )}
                    <LastWalletCheck wallet={wallet} />
                </div>
            </dd>
        </>
    )
}
