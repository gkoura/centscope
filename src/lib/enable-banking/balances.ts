import { parseOpeningBalance } from "../wallet-input.ts"

export type BankSource = { account: number; revision: string }
export type BankSummary = {
    mode: "sandbox" | "live" | "preview"
    institution: string
    revision: string
    expires: number
    expired: boolean
    labels: string[]
    currencies: (string | null)[]
    linked: number | null
    needsRelink: boolean
}
export type WalletBankSummary = {
    mode: BankSummary["mode"]
    expired: boolean
    accounts: (BankSource & { label: string; currency: string | null })[]
    linked: BankSource | null
    linkRevision: string | null
}
export function sameAccount(a?: BankSource | null, b?: BankSource | null) {
    return !!a && !!b && a.revision === b.revision && a.account === b.account
}
export type BankAmount = {
    amount: string
    currency: string
    type: "ITBD" | "CLBD" | "ITAV"
    date: string | null
}

// Keep the bank's decimal string intact. Missing data must never be treated as zero.
function select(rows: unknown[], type: BankAmount["type"]): BankAmount | null {
    const matches = rows.filter(
        (row) =>
            row &&
            typeof row === "object" &&
            "balance_type" in row &&
            row.balance_type === type
    )
    if (matches.length !== 1) return null
    const row = matches[0] as {
        balance_amount?: { amount?: unknown; currency?: unknown }
        reference_date?: unknown
    }
    const { amount, currency } = row.balance_amount ?? {}
    if (
        typeof amount !== "string" ||
        !/^-?\d+(?:\.\d{1,2})?$/.test(amount) ||
        typeof currency !== "string" ||
        !/^[A-Z]{3}$/.test(currency)
    )
        return null
    const normalized = parseOpeningBalance(amount)
    const date = row.reference_date
    if (
        normalized === null ||
        (date != null &&
            (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)))
    )
        return null
    return { amount: normalized, currency, type, date: date ?? null }
}

export function bankBalances(rows: unknown[]) {
    // Prefer interim booked. An ambiguous or malformed ITBD blocks fallback.
    const interim = rows.some(
        (row) =>
            row &&
            typeof row === "object" &&
            "balance_type" in row &&
            row.balance_type === "ITBD"
    )
    return {
        booked: select(rows, interim ? "ITBD" : "CLBD"),
        available: select(rows, "ITAV"),
    }
}

export const BALANCE_FRESH_MS = 15 * 60_000
export type BankReading = ReturnType<typeof bankBalances> & {
    readAt: number
    validUntil: number
}

export function bankReading(
    amounts: ReturnType<typeof bankBalances>,
    expires: number
): BankReading {
    const readAt = Date.now()
    return {
        ...amounts,
        readAt,
        validUntil: Math.min(readAt + BALANCE_FRESH_MS, expires),
    }
}

export function freshReading(reading: BankReading | undefined, now: number) {
    return (
        !!reading?.available &&
        reading.readAt <= now &&
        now < reading.validUntil
    )
}
