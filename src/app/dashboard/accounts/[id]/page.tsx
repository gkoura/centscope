import { Suspense } from "react"
import { Repeat2, Wallet } from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"
import { SectionLoading } from "@/components/site/section-loading"
import { OverviewSection } from "./_components/overview-section"
import { AccountWallets, AddWalletAction } from "./_components/account-sections"
import {
    OverviewTools,
    OverviewRecurring,
    OverviewBalances,
    OverviewPendingPayments,
} from "./_components/overview-content"
import type { TransactionQuery } from "@/lib/transaction-filters"
export default function AccountPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>
    searchParams: Promise<TransactionQuery>
}) {
    return (
        <main className="workspace-page overview-page">
            <header>
                <p className="eyebrow mb-2">YOUR MONEY, AT A GLANCE</p>
                <div className="flex items-center justify-between gap-3">
                    <h1 className="text-2xl font-semibold tracking-tight">
                        Overview
                    </h1>
                    <Suspense
                        fallback={<Skeleton className="h-11 w-36 rounded-xl" />}
                    >
                        <OverviewTools params={params} />
                    </Suspense>
                </div>
            </header>
            <Suspense fallback={<SectionLoading label="Loading balances…" />}>
                <OverviewBalances params={params} searchParams={searchParams} />
            </Suspense>
            <Suspense fallback={null}>
                <OverviewPendingPayments params={params} />
            </Suspense>
            <OverviewSection
                id="wallet-settings"
                title="Manage wallets"
                icon={
                    <Wallet
                        className="size-4 shrink-0 text-primary"
                        aria-hidden="true"
                    />
                }
                action={
                    <Suspense fallback={<Skeleton className="h-9 w-28" />}>
                        <AddWalletAction params={params} />
                    </Suspense>
                }
            >
                <Suspense
                    fallback={
                        <SectionLoading label="Loading wallet settings…" />
                    }
                >
                    <AccountWallets params={params} />
                </Suspense>
            </OverviewSection>
            <OverviewSection
                id="recurring-summary"
                title="Recurring transactions"
                icon={
                    <Repeat2
                        className="size-4 shrink-0 text-primary"
                        aria-hidden="true"
                    />
                }
            >
                <Suspense
                    fallback={
                        <SectionLoading label="Loading recurring transactions…" />
                    }
                >
                    <OverviewRecurring params={params} />
                </Suspense>
            </OverviewSection>
        </main>
    )
}
