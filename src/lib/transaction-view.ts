import "server-only"
import type { Prisma } from "@/generated/prisma/client"
import { movementInclude } from "@/lib/transfer-core"

export const transactionViewInclude = {
    entries: { include: movementInclude },
    expenseSpread: true,
    occurrence: { select: { ruleId: true } },
} satisfies Prisma.TransactionInclude

type TransactionRow = Prisma.TransactionGetPayload<{
    include: typeof transactionViewInclude
}>

/** Both transaction history and budget details expose the same authorized card data. */
export function transactionView(
    row: TransactionRow,
    financialAccountId: string,
    ownerId: string,
    selectedWallets: string[] = []
) {
    const entry = row.entries.find(
        (e) =>
            e.financialAccountId === financialAccountId &&
            (!selectedWallets.length ||
                selectedWallets.includes(e.accountWalletId))
    )!
    const owned = (e: typeof entry) =>
        e.accountWallet.wallet.ownerId === ownerId &&
        e.accountWallet.financialAccount.ownerId === ownerId
    const endpoint = (e: typeof entry) => ({
        available: owned(e),
        id: owned(e) ? e.accountWalletId : "",
        walletName: owned(e) ? e.accountWallet.wallet.name : "Other account",
        accountName: owned(e) ? e.accountWallet.financialAccount.name : "",
        amount: owned(e) ? e.amount.abs().toFixed(2) : "",
        currency: owned(e) ? e.accountWallet.wallet.currency : "",
    })
    const transfer =
        row.type === "TRANSFER"
            ? {
                  source: endpoint(
                      row.entries.find((e) => e.amount.isNegative())!
                  ),
                  destination: endpoint(
                      row.entries.find((e) => e.amount.isPositive())!
                  ),
                  direction:
                      row.entries.every(
                          (e) => e.financialAccountId === financialAccountId
                      ) &&
                      row.entries.every(
                          (e) =>
                              !selectedWallets.length ||
                              selectedWallets.includes(e.accountWalletId)
                      )
                          ? "INTERNAL"
                          : entry.amount.isNegative()
                            ? "OUT"
                            : "IN",
              }
            : null
    return {
        id: row.id,
        name: row.name,
        type: row.type,
        status: row.status,
        notes: row.notes,
        version: row.version,
        expenseSpread: row.expenseSpread,
        occurrence: row.occurrence,
        date: row.occurredAt.toISOString().slice(0, 10),
        amount: entry.amount.toFixed(2),
        currency: entry.accountWallet.wallet.currency,
        walletName: entry.accountWallet.wallet.name,
        canChangeStatus: row.entries.every(
            (e) =>
                owned(e) &&
                !e.accountWallet.archivedAt &&
                !e.accountWallet.wallet.archivedAt &&
                !e.accountWallet.financialAccount.archivedAt
        ),
        categoryIconKey: entry.category?.iconKey ?? null,
        parentCategoryIconKey: entry.category?.parent?.iconKey ?? null,
        categoryName:
            entry.category?.parent?.name ?? entry.category?.name ?? null,
        subcategoryName: entry.category?.parent ? entry.category.name : null,
        category:
            row.type === "TRANSFER"
                ? null
                : entry.category
                  ? `${entry.category.parent ? `${entry.category.parent.name} / ` : ""}${entry.category.name}`
                  : null,
        transfer,
    }
}
