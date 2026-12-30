"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { formatWalletMoney } from "@/lib/wallet-input"
import { loadBankBalances } from "@/lib/enable-banking/client"

export function BankBalances({
    label,
    userId,
    account,
    revision,
    expires,
}: {
    label: string
    userId: string
    account: number
    revision: string
    expires: number
}) {
    const [balances, setBalances] =
        useState<Awaited<ReturnType<typeof loadBankBalances>>>()
    const [pending, setPending] = useState(false)
    const [expired, setExpired] = useState(false)
    useEffect(() => {
        // Long consents can exceed the browser's maximum timer delay.
        let timer: ReturnType<typeof setTimeout>
        function checkExpiry() {
            const remaining = expires - Date.now()
            if (remaining <= 0) setExpired(true)
            else
                timer = setTimeout(checkExpiry, Math.min(remaining, 86_400_000))
        }
        timer = setTimeout(checkExpiry, 0)
        return () => clearTimeout(timer)
    }, [expires])
    if (expired)
        return (
            <p role="status">
                Balance access expired. Reload Settings to reconnect.
            </p>
        )
    async function read() {
        setPending(true)
        setBalances(undefined)
        try {
            setBalances(await loadBankBalances(userId, { account, revision }))
        } catch {
            setBalances(null)
        } finally {
            setPending(false)
        }
    }
    return (
        <div className="space-y-2 rounded-lg border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{label}</span>
                <Button variant="outline" disabled={pending} onClick={read}>
                    {pending
                        ? "Loading…"
                        : balances
                          ? "Refresh balances"
                          : "View balances"}
                </Button>
            </div>
            <div aria-live="polite">
                {balances === null ? (
                    <p>
                        Couldn’t load balances. Check the connection and try
                        again.
                    </p>
                ) : (
                    balances && (
                        <>
                            <dl className="space-y-1 tabular-nums">
                                {(["available", "booked"] as const).map(
                                    (key) => {
                                        const value = balances[key]
                                        if (key === "booked" && !value)
                                            return null
                                        return (
                                            <div
                                                key={key}
                                                className="flex flex-wrap justify-between gap-x-3"
                                            >
                                                <dt>
                                                    {key === "booked"
                                                        ? "Booked"
                                                        : "Available"}
                                                    {value &&
                                                        ` · ${value.type}`}
                                                </dt>
                                                <dd className="font-medium">
                                                    {value
                                                        ? formatWalletMoney(
                                                              value.amount,
                                                              value.currency
                                                          )
                                                        : "Unavailable"}
                                                </dd>
                                            </div>
                                        )
                                    }
                                )}
                            </dl>
                            <p className="mt-2 text-xs text-muted-foreground">
                                Read at{" "}
                                {new Date(balances.readAt).toLocaleTimeString(
                                    undefined,
                                    { timeStyle: "short" }
                                )}
                                .{" "}
                                {balances.available
                                    ? "Wallets use this available balance for 15 minutes."
                                    : "Enter your available balance manually on Overview."}
                                {balances.available?.date &&
                                    ` Bank date ${balances.available.date}.`}
                            </p>
                        </>
                    )
                )}
            </div>
        </div>
    )
}
