import type { Prisma } from "@/generated/prisma/client"

/** Group before rounding/spreading: one payment must have one remainder-cent policy. */
export function groupLedgerTransactions<
    T extends { amount: Prisma.Decimal; transaction: { id: string } },
>(entries: T[]): T[] {
    const grouped = new Map<string, T>()
    for (const entry of entries) {
        const previous = grouped.get(entry.transaction.id)
        grouped.set(
            entry.transaction.id,
            previous
                ? { ...previous, amount: previous.amount.add(entry.amount) }
                : { ...entry }
        )
    }
    return [...grouped.values()]
}
