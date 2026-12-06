import { centsMoney, moneyCents } from "./expense-spread.ts"
import { normalizeDecimalInput } from "./decimal-input.ts"

export type TransactionAllocation = { accountWalletId: string; amount: string }
export type AllocationInput = {
    accountWalletId: string
    amount: string
    allocations?: TransactionAllocation[]
}

/** Legacy forms/imports remain one allocation; callers never infer percentages. */
export function allocationsOf(input: AllocationInput): TransactionAllocation[] {
    return (
        input.allocations ?? [
            { accountWalletId: input.accountWalletId, amount: input.amount },
        ]
    )
}
export function allocationTotal(allocations: TransactionAllocation[]) {
    return centsMoney(
        allocations.reduce(
            (sum, row) => sum + moneyCents(row.amount),
            BigInt(0)
        )
    )
}
export function normalizeAllocations(value: unknown): TransactionAllocation[] {
    if (!Array.isArray(value) || !value.length || value.length > 100)
        throw new Error("Choose between 1 and 100 wallets.")
    const ids = new Set<string>()
    const rows = value
        .map((row): TransactionAllocation => {
            if (
                !row ||
                typeof row !== "object" ||
                typeof row.accountWalletId !== "string" ||
                !row.accountWalletId.trim() ||
                row.accountWalletId.length > 128
            )
                throw new Error("Choose an available wallet for every amount.")
            const accountWalletId = row.accountWalletId.trim()
            if (ids.has(accountWalletId))
                throw new Error("Choose each wallet only once.")
            ids.add(accountWalletId)
            const amount =
                typeof row.amount === "string"
                    ? normalizeDecimalInput(row.amount.trim())
                    : ""
            if (
                !/^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/.test(amount) ||
                moneyCents(amount) <= BigInt(0)
            )
                throw new Error(
                    "Enter a positive amount with up to 16 integer digits and 2 decimal places for every wallet."
                )
            return { accountWalletId, amount: centsMoney(moneyCents(amount)) }
        })
        .sort((a, b) => a.accountWalletId.localeCompare(b.accountWalletId))
    if (moneyCents(allocationTotal(rows)) > BigInt("999999999999999999"))
        throw new Error(
            "The transaction total must have at most 16 integer digits."
        )
    return rows
}
export function sameAllocations(left: AllocationInput, right: AllocationInput) {
    return (
        JSON.stringify(normalizeAllocations(allocationsOf(left))) ===
        JSON.stringify(normalizeAllocations(allocationsOf(right)))
    )
}
export function entryAllocations(
    entries: {
        accountWalletId: string
        amount: { abs(): { toFixed(places: number): string } }
    }[]
) {
    return entries.map((entry) => ({
        accountWalletId: entry.accountWalletId,
        amount: entry.amount.abs().toFixed(2),
    }))
}
