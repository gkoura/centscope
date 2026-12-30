"use client"

import { useQuery } from "@tanstack/react-query"
import { CircleAlert, CircleCheck } from "lucide-react"
import { cn } from "cn"
import { loadWalletConnection } from "@/lib/enable-banking/client"
import { BALANCE_FRESH_MS } from "@/lib/enable-banking/balances"
import {
    compareWalletBalance,
    formatWalletDifference,
} from "@/lib/wallet-input"
import type { CheckWallet } from "./wallet-check-controls"
import { useWorkspaceScope } from "./workspace-cache-provider"

// Calculate time remaining using the server clock even when the device clock is skewed.
function remainingTime(
    value: Awaited<ReturnType<typeof loadWalletConnection>> | false
) {
    return value && value.reading
        ? Math.max(0, value.reading.validUntil - value.serverTime)
        : BALANCE_FRESH_MS
}

export function useWalletComparison(wallet: CheckWallet, enabled: boolean) {
    const { userId } = useWorkspaceScope()
    const result = useQuery({
        // Outside the persisted workspace cache. The server verifies the
        // current link and decides whether the bank needs to be contacted.
        queryKey: ["wallet-comparison", userId, wallet.id, wallet.currency],
        enabled: enabled && !!userId,
        gcTime: 0,
        retry: false,
        refetchOnMount: true,
        refetchOnWindowFocus: "always",
        refetchOnReconnect: "always",
        queryFn: async ({ signal }) => {
            const connection = await loadWalletConnection(
                userId,
                wallet.id,
                signal
            )
            return connection === undefined ? (false as const) : connection
        },
        staleTime: ({ state }) => remainingTime(state.data),
        refetchInterval: ({ state }) => {
            const value = state.data
            if (state.error) return BALANCE_FRESH_MS
            if (!value || !value.linked) return false
            const remaining = remainingTime(value)
            return Math.max(
                1000,
                remaining - (Date.now() - state.dataUpdatedAt)
            )
        },
    })
    const connection = enabled && !result.isError ? result.data : undefined
    const reading = connection && !result.isStale ? connection.reading : null
    const available = reading?.available
    const comparison =
        available && available.currency === wallet.currency
            ? compareWalletBalance(wallet.balance, available.amount)
            : null
    return {
        connection,
        reading,
        comparison,
        isError: result.isError,
        loading: enabled && result.isFetching,
        refetch: result.refetch,
    }
}

export function Difference({
    comparison,
    currency,
    source,
}: {
    comparison: NonNullable<ReturnType<typeof compareWalletBalance>>
    currency: string
    source: "Sample" | "Bank" | "Actual"
}) {
    const matched = comparison.direction === "matched"
    const Icon = matched ? CircleCheck : CircleAlert
    return (
        <span
            className={cn(
                "inline-flex min-w-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ring-1 ring-inset",
                matched
                    ? "bg-green-100 text-green-900 ring-green-600/25 dark:bg-green-950 dark:text-green-200 dark:ring-green-400/40"
                    : "bg-red-100 text-red-800 ring-red-600/25 dark:bg-red-950 dark:text-red-200 dark:ring-red-400/40"
            )}
            title={
                source === "Actual"
                    ? "Actual balance minus CentScope"
                    : "Available balance minus CentScope"
            }
        >
            <Icon className="size-3.5 shrink-0" aria-hidden />
            <span className="wrap-anywhere">
                {matched
                    ? source === "Sample"
                        ? "Sample matched"
                        : "Matched"
                    : `${source} ${formatWalletDifference(comparison, currency)}`}
            </span>
        </span>
    )
}

export function WalletDifference({ wallet }: { wallet: CheckWallet }) {
    const { connection, comparison, loading, isError } = useWalletComparison(
        wallet,
        true
    )
    if (!connection && !isError && !loading) return null
    if (connection && !connection.linkRevision) return null
    return (
        <div role="status" className="mt-1 px-1 text-xs text-muted-foreground">
            {comparison ? (
                <Difference
                    comparison={comparison}
                    currency={wallet.currency}
                    source={
                        connection && connection.mode === "preview"
                            ? "Sample"
                            : "Bank"
                    }
                />
            ) : loading ? (
                "Checking…"
            ) : (
                "Bank balance unavailable"
            )}
        </div>
    )
}
