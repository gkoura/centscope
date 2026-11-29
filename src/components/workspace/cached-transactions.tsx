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
import { TransactionPageSize } from "./transaction-page-size"
import {
    transactionPagination,
    transactionPageSizeQuery,
} from "@/lib/transaction-pagination"
import { Button } from "@/components/ui/button"
import {
    Empty,
    EmptyHeader,
    EmptyTitle,
    EmptyDescription,
    EmptyMedia,
    EmptyContent,
} from "@/components/ui/empty"
import { ReceiptText, ChevronLeft, ChevronRight } from "lucide-react"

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
    const pagination = transactionPagination(period, query)
    const { before, after } = pagination
    const paginationQuery = transactionPageSizeQuery(pagination)
    const base = `/dashboard/accounts/${id}/transactions`
    const filterQuery = Object.fromEntries(
        Object.entries(filters).filter(([, value]) => value)
    ) as Record<string, string>
    const currentQuery = {
        ...filterQuery,
        ...periodQuery(period),
        ...paginationQuery,
    }
    if (period.view !== "custom") {
        delete currentQuery.from
        delete currentQuery.to
    }
    const pageHref = (cursor?: { before?: string; after?: string }) =>
        `${base}?${new URLSearchParams({ ...currentQuery, ...cursor })}`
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
                    paginationQuery={paginationQuery}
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
            <TransactionPageSize
                basePath={base}
                query={currentQuery}
                pagination={pagination}
                shown={history.transactions.length}
                total={activity.count}
            />
            {history.transactions.length ? (
                <section aria-label="Transaction history">
                    <div className="sr-only">
                        <h2>
                            {pagination.unpaginated
                                ? "All transactions"
                                : "Transactions"}
                        </h2>
                    </div>
                    <BulkTransactionFeed
                        key={pageHref({
                            ...(before ? { before } : {}),
                            ...(after ? { after } : {}),
                        })}
                        wallets={wallets}
                        categories={categories}
                        accountId={id}
                        selecting={selecting}
                        onSelectingChange={setSelecting}
                        transactions={history.transactions}
                        returnTo={pageHref({
                            ...(before ? { before } : {}),
                            ...(after ? { after } : {}),
                        })}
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
                                            ? `${base}?${new URLSearchParams({ ...periodQuery(period), ...paginationQuery })}`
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
            {!pagination.unpaginated &&
                (history.previousCursor ||
                    history.nextCursor ||
                    before ||
                    after) && (
                    <nav
                        aria-label="Transaction pages"
                        className="flex items-center justify-between gap-3 border-t pt-5"
                    >
                        <Button
                            variant="outline"
                            disabled={!history.previousCursor}
                            nativeButton={!history.previousCursor}
                            render={
                                history.previousCursor ? (
                                    <Link
                                        href={pageHref({
                                            after: history.previousCursor,
                                        })}
                                    />
                                ) : undefined
                            }
                        >
                            <ChevronLeft data-icon="inline-start" />
                            Newer
                        </Button>
                        <Link
                            href={pageHref()}
                            className="text-xs text-muted-foreground"
                        >
                            First page
                        </Link>
                        <Button
                            variant="outline"
                            disabled={!history.nextCursor}
                            nativeButton={!history.nextCursor}
                            render={
                                history.nextCursor ? (
                                    <Link
                                        href={pageHref({
                                            before: history.nextCursor,
                                        })}
                                    />
                                ) : undefined
                            }
                        >
                            Older
                            <ChevronRight data-icon="inline-end" />
                        </Button>
                    </nav>
                )}
        </div>
    )
}
