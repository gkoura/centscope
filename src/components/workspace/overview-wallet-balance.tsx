"use client"

import { useLayoutEffect, useRef, useState } from "react"
import { ChevronDown, Pencil, RefreshCw, X } from "lucide-react"
import { finishWalletCheck } from "@/app/dashboard/accounts/[id]/wallets/check-actions"
import {
    Popover,
    PopoverContent,
    PopoverTitle,
    PopoverTrigger,
} from "@/components/ui/popover"
import { WalletBankOptions } from "./wallet-bank-options"
import { compareWalletBalance, formatWalletMoney } from "@/lib/wallet-input"
import { LastWalletCheck, type CheckWallet } from "./wallet-check-controls"
import { Difference, useWalletComparison } from "./wallet-difference"
import { useWorkspaceScope } from "./workspace-cache-provider"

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
    const bank = useWalletComparison(wallet, bankingEnabled && type === "BANK")
    const { connection, reading, comparison } = bank
    const bankCheck = bankingEnabled && type === "BANK" && connection !== false
    const linked = connection && connection.linked
    const [manual, setManual] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState("")
    const [open, setOpen] = useState(false)
    const [linkPending, setLinkPending] = useState(false)
    const trigger = useRef<HTMLButtonElement>(null)
    const entered =
        manual !== null ? compareWalletBalance(balance, manual) : null

    useLayoutEffect(() => {
        function clear() {
            if (document.hidden) {
                setManual(null)
                setError("")
            }
        }
        document.addEventListener("visibilitychange", clear)
        return () => {
            document.removeEventListener("visibilitychange", clear)
            setManual(null)
            setError("")
        }
    }, [userId])

    async function refreshBalances() {
        setError("")
        try {
            await Promise.all([
                bank.refetch({ cancelRefetch: false }),
                refresh(),
            ])
        } catch {
            setError("Couldn’t refresh the wallet. Try again.")
        }
    }

    function startManual() {
        setOpen(false)
        setError("")
        setManual("")
        void refresh().catch(() =>
            setError("Couldn’t refresh the wallet. Try again.")
        )
    }

    async function saveManual() {
        if (entered?.direction !== "matched") return
        setBusy(true)
        setError("")
        try {
            const result = await finishWalletCheck(
                accountId,
                id,
                userId,
                currency,
                entered.amount
            )
            if (result === "saved") {
                setManual(null)
                trigger.current?.focus()
                return
            }
            await refresh()
            setError("The wallet changed. Check the amount again.")
        } catch {
            setError("Couldn’t save the check. Try again.")
        } finally {
            setBusy(false)
        }
    }

    const title = bankCheck
        ? `Refresh ${name} comparison`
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
                    disabled={bank.loading || busy || linkPending}
                    className={iconButton + " bg-current/10"}
                    onClick={bankCheck ? refreshBalances : startManual}
                >
                    {bankCheck ? (
                        <RefreshCw
                            aria-hidden
                            className={
                                bank.loading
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
                    {bankCheck && (
                        <Popover
                            open={open}
                            onOpenChange={(next, event) => {
                                if (linkPending) event.cancel()
                                else setOpen(next)
                            }}
                        >
                            <PopoverTrigger
                                disabled={busy}
                                className="group/comparison inline-flex min-h-9 max-w-full cursor-pointer flex-wrap items-center gap-x-1.5 gap-y-1 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2"
                            >
                                <span className="sr-only">
                                    {name} bank options,{" "}
                                </span>
                                <span
                                    aria-live="polite"
                                    className="inline-flex min-w-0 items-center"
                                >
                                    {comparison && connection ? (
                                        <Difference
                                            comparison={comparison}
                                            currency={currency}
                                            source={
                                                connection.mode === "preview"
                                                    ? "Sample"
                                                    : "Bank"
                                            }
                                        />
                                    ) : (
                                        <span className="rounded-full bg-current/10 px-2.5 py-1 font-medium">
                                            {bank.loading
                                                ? "Checking…"
                                                : bank.isError || linked
                                                  ? "Bank unavailable"
                                                  : connection?.linkRevision ||
                                                      connection?.expired
                                                    ? "Reconnect bank"
                                                    : connection
                                                      ? "Link account"
                                                      : "Connect bank"}
                                        </span>
                                    )}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                    {reading && (
                                        <time
                                            dateTime={new Date(
                                                reading.readAt
                                            ).toISOString()}
                                            className="opacity-80"
                                        >
                                            <span className="sr-only">
                                                Bank read at{" "}
                                            </span>
                                            {new Date(
                                                reading.readAt
                                            ).toLocaleTimeString(undefined, {
                                                timeStyle: "short",
                                            })}
                                        </time>
                                    )}
                                    <ChevronDown
                                        aria-hidden
                                        className="size-3.5 group-aria-expanded/comparison:rotate-180 motion-safe:transition-transform"
                                    />
                                </span>
                            </PopoverTrigger>
                            <PopoverContent
                                align="start"
                                sideOffset={6}
                                finalFocus={manual === null}
                                className="max-h-(--available-height) w-80 max-w-[calc(100vw-2rem)] gap-1 overflow-y-auto overscroll-contain rounded-2xl p-2 shadow-lg motion-reduce:animate-none"
                            >
                                <PopoverTitle className="sr-only">
                                    {name} bank options
                                </PopoverTitle>
                                <WalletBankOptions
                                    accountId={accountId}
                                    wallet={wallet}
                                    bank={bank}
                                    busy={linkPending}
                                    onPending={setLinkPending}
                                    onSaved={() => setOpen(false)}
                                    onManual={startManual}
                                />
                                {wallet.lastCheck && (
                                    <div className="px-2.5 pb-1 text-xs text-muted-foreground">
                                        <LastWalletCheck wallet={wallet} />
                                    </div>
                                )}
                            </PopoverContent>
                        </Popover>
                    )}
                    {manual !== null && (
                        <>
                            <div className="flex w-full items-center justify-between gap-1">
                                <span role="status">
                                    {entered ? (
                                        <Difference
                                            comparison={entered}
                                            currency={currency}
                                            source="Actual"
                                        />
                                    ) : manual ? (
                                        "Enter a valid amount"
                                    ) : (
                                        "Enter actual balance"
                                    )}
                                </span>
                                <button
                                    className={iconButton}
                                    type="button"
                                    aria-label={`Dismiss manual check for ${name}`}
                                    disabled={busy}
                                    onClick={() => {
                                        setManual(null)
                                        setError("")
                                        trigger.current?.focus()
                                    }}
                                >
                                    <X className="size-4" aria-hidden />
                                </button>
                            </div>
                            <input
                                type="text"
                                inputMode="decimal"
                                autoComplete="off"
                                autoFocus
                                className="my-1 h-9 w-full max-w-48 min-w-0 rounded-md border border-current/50 px-2 text-base tabular-nums"
                                aria-label={`Actual ${name} balance in ${currency}`}
                                placeholder={`0.00 ${currency}`}
                                value={manual}
                                disabled={busy}
                                onChange={(event) =>
                                    setManual(event.target.value)
                                }
                            />
                            {entered?.direction === "matched" && (
                                <button
                                    type="button"
                                    className={action}
                                    onClick={saveManual}
                                    disabled={busy}
                                >
                                    {busy ? "Saving…" : "Save match"}
                                </button>
                            )}
                        </>
                    )}
                    {error && <p role="alert">{error}</p>}
                    {!bankCheck && <LastWalletCheck wallet={wallet} />}
                </div>
            </dd>
        </>
    )
}
