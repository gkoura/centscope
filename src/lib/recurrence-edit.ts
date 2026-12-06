import {
    sameAllocations,
    allocationsOf,
    allocationTotal,
} from "./transaction-allocations.ts"
import type { TransactionInput } from "./transaction-input.ts"
import {
    shiftMonth,
    validSpread,
    type ExpenseSpread,
} from "./expense-spread.ts"

export class RecurrenceError extends Error {}

export type SeriesTransactionValues = Pick<
    TransactionInput,
    | "name"
    | "type"
    | "status"
    | "notes"
    | "allocations"
    | "amount"
    | "categoryId"
    | "accountWalletId"
    | "date"
> & { spread: ExpenseSpread | null }

export function spreadOffset(date: string, start: string) {
    return (
        (Number(start.slice(0, 4)) - Number(date.slice(0, 4))) * 12 +
        Number(start.slice(5, 7)) -
        Number(date.slice(5, 7))
    )
}

export function spreadForOccurrence(
    spread: ExpenseSpread,
    anchor: string,
    date: string
) {
    const value = {
        startMonth: shiftMonth(
            date.slice(0, 7),
            spreadOffset(anchor, spread.startMonth)
        ),
        monthCount: spread.monthCount,
    }
    if (!validSpread(value))
        throw new RecurrenceError(
            "The expense spread extends outside supported dates."
        )
    return value
}

// Compare with the saved occurrence, never with client-supplied original values.
export function transactionSeriesChanges(
    before: SeriesTransactionValues,
    input: TransactionInput
) {
    const changes: Partial<Omit<SeriesTransactionValues, "date">> = {}
    for (const key of [
        "name",
        "type",
        "status",
        "notes",
        "amount",
        "categoryId",
        "accountWalletId",
    ] as const) {
        if (input[key] !== before[key])
            Object.assign(changes, { [key]: input[key] })
    }
    if (allocationsOf(before).length > 1 || allocationsOf(input).length > 1) {
        delete changes.amount
        delete changes.accountWalletId
        if (!sameAllocations(before, input))
            changes.allocations = allocationsOf(input)
    }
    const spread = input.type === "EXPENSE" ? (input.spread ?? null) : null
    if (
        input.applySpreadToSeries ||
        spread?.startMonth !== before.spread?.startMonth ||
        spread?.monthCount !== before.spread?.monthCount
    )
        changes.spread = spread
    return changes
}

export function applyTransactionSeriesChanges(
    before: SeriesTransactionValues,
    changes: ReturnType<typeof transactionSeriesChanges>,
    anchor: string
): SeriesTransactionValues {
    return {
        ...before,
        ...changes,
        ...(changes.allocations
            ? {
                  amount: allocationTotal(changes.allocations),
                  accountWalletId: changes.allocations[0].accountWalletId,
              }
            : before.allocations &&
                (changes.amount !== undefined ||
                    changes.accountWalletId !== undefined)
              ? {
                    allocations: [
                        {
                            accountWalletId:
                                changes.accountWalletId ??
                                before.accountWalletId,
                            amount: changes.amount ?? before.amount,
                        },
                    ],
                }
              : {}),
        spread:
            (changes.type ?? before.type) !== "EXPENSE"
                ? null
                : changes.spread === undefined
                  ? before.spread
                  : changes.spread
                    ? spreadForOccurrence(changes.spread, anchor, before.date)
                    : null,
    }
}
