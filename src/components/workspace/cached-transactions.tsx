"use client"
import { useEffect, useRef, useState } from "react"
import { useWorkspaceQuery } from "./use-workspace-query"
import { WorkspaceQueryState } from "./workspace-query-state"
import { periodQuery } from "@/lib/account-period"
import Link from "next/link"
import { RecurringSync } from "@/components/financial-accounts/recurring-sync"
import { type TransactionQuery } from "@/lib/transaction-filters"
import { PeriodControls } from "@/components/workspace/period-controls"
import { TransactionControls } from "@/components/workspace/transaction-controls"
import { BulkTransactionFeed } from "@/components/workspace/bulk-transaction-feed"
import { TransactionSummary } from "@/components/workspace/transaction-summary"
import { TransactionUpdateTime } from "./transaction-update-time"
import { WalletCheckPanel } from "./wallet-check-panel"
import { Button } from "@/components/ui/button"
import {
    Empty,
    EmptyHeader,
    EmptyTitle,
    EmptyDescription,
    EmptyMedia,
    EmptyContent,
} from "@/components/ui/empty"
import { ReceiptText } from "lucide-react"

export function CachedTransactions({
    accountId: id,
    query,
}: {
    accountId: string
    query: TransactionQuery
}) {
    const reference = useWorkspaceQuery("reference", id)
    const result = useWorkspaceQuery("transactions", id, query)
    const filterBar = useRef<HTMLDivElement>(null)
    const [selecting, setSelecting] = useState(false)
    const ready = Boolean(reference.data && result.data)
    useEffect(() => {
        const element = filterBar.current
        const area = element?.closest<HTMLElement>(".account-area")
        if (!element || !area) return
        const update = () =>
            area.style.setProperty(
                "--transaction-filters-height",
                `${element.getBoundingClientRect().height}px`
            )
        update()
        const observer = new ResizeObserver(update)
        observer.observe(element)
        return () => {
            observer.disconnect()
            area.style.removeProperty("--transaction-filters-height")
        }
    }, [ready])
    if (!reference.data || !result.data)
        return (
            <WorkspaceQueryState
                queries={[reference, result]}
                label="Loading this period’s transactions…"
            />
        )
    const { wallets, categories } = reference.data
    const { history, activity, period, filters } = result.data
    const base = `/dashboard/accounts/${id}/transactions`
    const filterQuery = Object.fromEntries(
        Object.entries(filters).filter(([, value]) => value)
    ) as Record<string, string>
    const currentQuery = {
        ...filterQuery,
        ...periodQuery(period),
    }
    if (period.view !== "custom") {
        delete currentQuery.from
        delete currentQuery.to
    }
    const returnTo = `${base}?${new URLSearchParams(currentQuery)}`
    const selectedFilters = Boolean(
        filters.q ||
        filters.wallet ||
        filters.category ||
        filters.type ||
        filters.status
    )
    return (
        <div className="transaction-workspace flex min-w-0 flex-col gap-3">
            <RecurringSync accountId={id} />
            <TransactionSummary
                selectedWallets={filters.wallet}
                wallets={wallets}
                activity={activity}
                accountId={id}
                periodQuery={periodQuery(period)}
            />
            <TransactionUpdateTime
                timestamp={reference.data.lastTransactionUpdate}
            />
            <WalletCheckPanel
                key={reference.data.bankingEnabled ? "bank" : "manual"}
                accountId={id}
                bankingEnabled={reference.data.bankingEnabled}
                wallets={wallets}
                refreshing={reference.isFetching || reference.isPlaceholderData}
                refresh={reference.refetch}
            />
            <div
                ref={filterBar}
                className="transaction-toolbar sticky-filter-bar"
            >
                <PeriodControls
                    compact
                    period={period}
                    basePath={base}
                    query={currentQuery}
                />
                <TransactionControls
                    accountId={id}
                    period={period}
                    filters={filters}
                    wallets={wallets}
                    categories={categories}
                    onSelectTransactions={
                        history.transactions.some(
                            (transaction) =>
                                transaction.type !== "OPENING_BALANCE" &&
                                transaction.canChangeStatus
                        )
                            ? () => setSelecting(true)
                            : undefined
                    }
                />
            </div>
            {history.transactions.length ? (
                <section aria-label="Transaction history">
                    <div className="sr-only">
                        <h2>All transactions</h2>
                    </div>
                    <BulkTransactionFeed
                        key={returnTo}
                        wallets={wallets}
                        categories={categories}
                        accountId={id}
                        selecting={selecting}
                        onSelectingChange={setSelecting}
                        transactions={history.transactions}
                        returnTo={returnTo}
                    />
                </section>
            ) : (
                <Empty className="border bg-card py-12">
                    <EmptyHeader>
                        <EmptyMedia variant="icon">
                            <ReceiptText />
                        </EmptyMedia>
                        <EmptyTitle>
                            {selectedFilters
                                ? "No matching transactions"
                                : "A fresh page for this period"}
                        </EmptyTitle>
                        <EmptyDescription>
                            {selectedFilters
                                ? "Try another search or clear the filters. Your selected period will stay the same."
                                : "No entries for these dates. Browse another period or add a transaction."}
                        </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                        <Button
                            variant="outline"
                            nativeButton={false}
                            render={
                                <Link
                                    href={
                                        selectedFilters
                                            ? `${base}?${new URLSearchParams({ ...periodQuery(period) })}`
                                            : base
                                    }
                                    scroll={false}
                                />
                            }
                        >
                            {selectedFilters
                                ? "Clear filters"
                                : "Go to this month"}
                        </Button>
                    </EmptyContent>
                </Empty>
            )}
        </div>
    )
}
