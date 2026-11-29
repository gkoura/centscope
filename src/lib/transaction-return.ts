import { validDay, type AccountPeriod } from "./account-period.ts"

/** Only return to an authorized account's transaction, budget or analytics workspace. */
export function transactionReturnPath(
    value: unknown,
    accountId: string,
    date?: string
) {
    const base = `/dashboard/accounts/${accountId}/transactions`
    if (
        typeof value === "string" &&
        value.length <= 4096 &&
        value.startsWith(`/dashboard/accounts/${accountId}/`)
    ) {
        const url = new URL(value, "https://fintrack.invalid")
        if (
            url.origin === "https://fintrack.invalid" &&
            [
                base,
                `/dashboard/accounts/${accountId}/budgets`,
                `/dashboard/accounts/${accountId}/analytics`,
            ].includes(url.pathname)
        )
            return `${url.pathname}${url.search}`
    }
    return date && validDay(date)
        ? `${base}?view=month&month=${date.slice(0, 7)}`
        : base
}
export function periodEntryDate(period: AccountPeriod, today: string) {
    if (period.view === "all") return today
    return today < period.from
        ? period.from
        : today > period.to
          ? period.to
          : today
}
