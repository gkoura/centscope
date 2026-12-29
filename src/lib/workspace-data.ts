import "server-only"
import { headers } from "next/headers"
import { requireVerifiedSession } from "@/lib/auth/session"
import { bankMode, canUseBank } from "@/lib/enable-banking/consent"
import { financialAccess } from "@/lib/financial-access"
import { prisma } from "@/lib/prisma"
import {
    getRecurringBudgets,
    getBudgetComparison,
    getBudgetInventory,
    getBudgetTransactions,
} from "@/lib/budget-reading"
import { getOwnedPendingPayments } from "@/lib/pending-payments-data"
import { listOwnedRecurringSummary } from "@/lib/recurring"
import {
    workspaceAccount,
    workspaceAccounts,
    workspaceWallets,
} from "@/lib/account-workspace"
import { listOwnedAccountCategories } from "@/lib/categories"
import {
    listOwnedAccountTransactions,
    listOwnedTransactionSuggestions,
} from "@/lib/transactions"
import { getOwnedAccountActivity } from "@/lib/account-summary-data"
import { getOwnedSmoothedBalanceHistory } from "@/lib/smoothed-balance-data"
import { getOwnedMonthlyTrends } from "@/lib/monthly-trends-data"
import { rollingTrendBounds } from "@/lib/monthly-trends"
import { getOwnedMonthlyAnalysis } from "@/lib/monthly-analysis-data"
import { listOwnedTransferWallets } from "@/lib/transfers"
import { resolveAccountPeriod } from "@/lib/account-period"
import {
    activityFilters,
    parseTransactionFilters,
} from "@/lib/transaction-filters"
import type { WorkspaceRequest } from "@/lib/workspace-cache-policy"

type Account = Awaited<ReturnType<typeof workspaceAccount>>

// Audit rows survive deletion. Edits can store the account inside "after",
// and transfers can affect both endpoints. Only manual creates and imports
// have a request fingerprint. Scheduled generation runs even on page visits.
async function lastTransactionChange(accountId: string) {
    const { actorId } = await financialAccess(accountId)
    const [result] = await prisma.$queryRaw<{ updated: Date | null }[]>`
        SELECT MAX("createdAt") AS updated
        FROM transaction_change
        WHERE "actorId" = ${actorId}
          AND (
              snapshot->>'financialAccountId' = ${accountId}
              OR snapshot->'financialAccountIds' ? ${accountId}
              OR snapshot->'after'->>'financialAccountId' = ${accountId}
          )
          AND (
              (action = 'CREATED' AND snapshot ? 'requestFingerprint')
              OR action IN ('DELETED', 'STATUS_CHANGED', 'REPEAT_UPDATED')
              OR (action = 'UPDATED' AND (
                  ((snapshot->'before') - 'version') IS DISTINCT FROM ((snapshot->'after') - 'version')
                  OR snapshot->'ruleBefore' IS DISTINCT FROM snapshot->'ruleAfter'
                  OR snapshot->'repeatCreated' <> 'null'::jsonb
              ))
          )
          AND COALESCE(snapshot->>'type', snapshot->'after'->>'type', '') <> 'OPENING_BALANCE'
          AND NOT snapshot ? 'walletDeleted'
    `
    return result.updated?.toISOString() ?? null
}

async function reference(accountId: string, account: Account) {
    const [
        wallets,
        categories,
        lastTransactionUpdate,
        session,
        requestHeaders,
    ] = await Promise.all([
        workspaceWallets(accountId),
        listOwnedAccountCategories(accountId),
        lastTransactionChange(accountId),
        requireVerifiedSession(),
        headers(),
    ])
    // UI hint only. Bank routes and actions independently check the session.
    const bankingEnabled = canUseBank(bankMode(requestHeaders), session.user)
    return {
        account,
        wallets,
        categories,
        lastTransactionUpdate,
        bankingEnabled,
    }
}
async function transactions(
    accountId: string,
    query: NonNullable<WorkspaceRequest["query"]>
) {
    const period = resolveAccountPeriod(
        query,
        new Date().toISOString().slice(0, 10)
    )
    const filters = {
        ...parseTransactionFilters(query),
        from: period.from || undefined,
        to: period.to || undefined,
    }
    const [history, activity] = await Promise.all([
        listOwnedAccountTransactions(accountId, filters),
        getOwnedAccountActivity(accountId, activityFilters(filters)),
    ])
    return { history, activity, period, filters }
}
async function balanceHistory(
    accountId: string,
    month: string,
    includeCurrent: boolean
) {
    const wallets = await workspaceWallets(accountId)
    const bounds = includeCurrent ? rollingTrendBounds(month, true) : null
    return getOwnedSmoothedBalanceHistory(
        accountId,
        bounds?.endMonth ?? month,
        wallets.map((wallet) => wallet.currency),
        bounds?.startMonth
    )
}
async function analysis(
    accountId: string,
    query: NonNullable<WorkspaceRequest["query"]>,
    account: Account
) {
    const wallets = await workspaceWallets(accountId)
    const month = String(query.month)
    const mode = query.mode === "actual" ? "actual" : "smoothed"
    const currency = ["EUR", "GBP", "USD"].includes(String(query.currency))
        ? String(query.currency)
        : account.reportingCurrency
    const wallet = wallets.some((item) => item.id === query.wallet)
        ? String(query.wallet)
        : ""
    return {
        account,
        wallets,
        month,
        mode,
        currency,
        wallet,
        ...(await getOwnedMonthlyAnalysis(
            accountId,
            month,
            mode,
            currency,
            wallet || undefined
        )),
    }
}

export type WorkspaceData = {
    accounts: Awaited<ReturnType<typeof workspaceAccounts>>
    reference: Awaited<ReturnType<typeof reference>>
    transactions: Awaited<ReturnType<typeof transactions>>
    activity: Awaited<ReturnType<typeof getOwnedAccountActivity>>
    balanceHistory: Awaited<ReturnType<typeof balanceHistory>>
    monthlyTrends: Awaited<ReturnType<typeof getOwnedMonthlyTrends>>
    suggestions: Awaited<ReturnType<typeof listOwnedTransactionSuggestions>>
    analysis: Awaited<ReturnType<typeof analysis>>
    transferWallets: Awaited<ReturnType<typeof listOwnedTransferWallets>>
    recurring: Awaited<ReturnType<typeof listOwnedRecurringSummary>>
    budgetComparison: Awaited<ReturnType<typeof getBudgetComparison>>
    budgetInventory: Awaited<ReturnType<typeof getBudgetInventory>>
    budgetTransactions: Awaited<ReturnType<typeof getBudgetTransactions>>
    budgets: Awaited<ReturnType<typeof getRecurringBudgets>>
    pendingPayments: Awaited<ReturnType<typeof getOwnedPendingPayments>>
}

export async function readWorkspaceData(
    request: WorkspaceRequest,
    account?: Account
): Promise<WorkspaceData[keyof WorkspaceData]> {
    if (request.resource === "accounts") return workspaceAccounts()
    // The API passes the already authorized account instead of looking it up again.
    if (!account || account.id !== request.accountId)
        throw new Error("An owned account is required.")
    const id = account.id
    const query = request.query ?? {}
    switch (request.resource) {
        case "reference":
            return reference(id, account)
        case "transactions":
            return transactions(id, query)
        case "activity": {
            const period = resolveAccountPeriod(
                query,
                new Date().toISOString().slice(0, 10)
            )
            return getOwnedAccountActivity(id, {
                ...parseTransactionFilters(query),
                from: period.from || undefined,
                to: period.to || undefined,
            })
        }
        case "balanceHistory":
            return balanceHistory(
                id,
                String(query.month),
                query.includeCurrent === "true"
            )
        case "monthlyTrends":
            return getOwnedMonthlyTrends(
                id,
                query.view === "all" ? "all" : String(query.month),
                query.includeCurrent === "true"
            )
        case "suggestions":
            return listOwnedTransactionSuggestions(id)
        case "analysis":
            return analysis(id, query, account)
        case "transferWallets":
            return listOwnedTransferWallets(id)
        case "recurring":
            return listOwnedRecurringSummary(id)
        case "budgetComparison":
            return getBudgetComparison(
                id,
                String(query.month),
                query.mode === "actual" ? "actual" : "smoothed",
                query.includeCurrent === "true"
            )
        case "budgetInventory":
            return getBudgetInventory(id)
        case "budgetTransactions":
            return getBudgetTransactions(
                id,
                String(query.budgetId),
                String(query.date),
                query.mode === "smoothed" ? "smoothed" : "actual",
                query.scope === "month" ? "month" : "budget"
            )
        case "budgets":
            return getRecurringBudgets(
                id,
                query.cadence as import("@/lib/budget-period").BudgetCadence,
                String(query.date),
                query.mode === "smoothed" ? "smoothed" : "actual"
            )
        case "pendingPayments":
            return getOwnedPendingPayments(id)
    }
}
