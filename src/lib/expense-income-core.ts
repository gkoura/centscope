import "server-only"
import { Prisma } from "@/generated/prisma/client"
import {
    allocationsOf,
    normalizeAllocations,
    allocationTotal,
    type AllocationInput,
} from "@/lib/transaction-allocations"

export function normalizedAllocationInput<T extends AllocationInput>(
    input: T
): T {
    const allocations = normalizeAllocations(allocationsOf(input))
    return {
        ...input,
        accountWalletId: allocations[0].accountWalletId,
        amount: allocationTotal(allocations),
        ...(input.allocations ? { allocations } : {}),
    }
}
export function signedEntryTotal(
    entries: { amount: { toFixed(places: number): string } }[]
) {
    return entries
        .reduce((sum, e) => sum.add(e.amount.toFixed(2)), new Prisma.Decimal(0))
        .toFixed(2)
}
export function availableExpenseIncomeEntries(
    entries: {
        financialAccountId: string
        accountWalletId: string
        categoryId?: string | null
        amount: Prisma.Decimal
        accountWallet: {
            archivedAt: Date | null
            wallet: {
                currency: string
                archivedAt: Date | null
                ownerId: string
            }
        }
    }[],
    accountId: string,
    ownerId: string
) {
    return (
        entries.length > 0 &&
        entries.every(
            (e) =>
                e.financialAccountId === accountId &&
                e.accountWallet.wallet.ownerId === ownerId &&
                !e.accountWallet.archivedAt &&
                !e.accountWallet.wallet.archivedAt &&
                e.accountWallet.wallet.currency ===
                    entries[0].accountWallet.wallet.currency
        ) &&
        new Set(entries.map((e) => e.accountWalletId)).size === entries.length
    )
}

/** Single-wallet edits retain entry IDs; split replacements commit atomically. */
export async function writeExpenseEntries(
    tx: Prisma.TransactionClient,
    transactionId: string,
    accountId: string,
    type: "EXPENSE" | "INCOME",
    categoryId: string,
    input: AllocationInput,
    previous: { id: string; accountWalletId: string }[]
) {
    const allocations = normalizeAllocations(allocationsOf(input))
    const sign = type === "EXPENSE" ? -1 : 1
    if (previous.length === 1 && allocations.length === 1) {
        await tx.ledgerEntry.update({
            where: { id: previous[0].id },
            data: {
                accountWalletId: allocations[0].accountWalletId,
                categoryId,
                amount: new Prisma.Decimal(allocations[0].amount).mul(sign),
            },
        })
    } else {
        await tx.ledgerEntry.deleteMany({ where: { transactionId } })
        await tx.ledgerEntry.createMany({
            data: allocations.map((e) => ({
                transactionId,
                financialAccountId: accountId,
                accountWalletId: e.accountWalletId,
                categoryId,
                amount: new Prisma.Decimal(e.amount).mul(sign),
            })),
        })
    }
}
