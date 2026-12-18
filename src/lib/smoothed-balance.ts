import {
    centsMoney,
    moneyCents,
    shiftMonth,
    type ExpenseSpread,
} from "./expense-spread.ts"
import { trendMonths } from "./monthly-trends.ts"

export type BalanceEntry = {
    type: string
    status: string
    amount: string
    currency: string
    date: string
    spread: ExpenseSpread | null
}

export const BALANCE_HISTORY_MONTHS = 11

/** Aggregate each posted movement once, then carry balances across quiet months. */
export function smoothedBalanceHistory(
    entries: BalanceEntry[],
    endMonth: string,
    currencies: string[],
    startMonth = shiftMonth(endMonth, 1 - BALANCE_HISTORY_MONTHS),
    includeHistory = false
) {
    return [...new Set(currencies)].map((currency) => {
        const changes = new Map<string, { actual: bigint; smoothed: bigint }>()
        let firstMonth = endMonth
        function add(month: string, actual: bigint, smoothed: bigint) {
            if (month > endMonth) return
            if (month < firstMonth) firstMonth = month
            const change = changes.get(month) ?? {
                actual: BigInt(0),
                smoothed: BigInt(0),
            }
            change.actual += actual
            change.smoothed += smoothed
            changes.set(month, change)
        }
        for (const entry of entries) {
            if (entry.currency !== currency || entry.status !== "POSTED")
                continue
            const amount = moneyCents(entry.amount)
            const month = entry.date.slice(0, 7)
            if (entry.type !== "EXPENSE" || !entry.spread) {
                add(month, amount, amount)
                continue
            }
            add(month, amount, BigInt(0))
            const total = amount < BigInt(0) ? -amount : amount
            const count = BigInt(entry.spread.monthCount)
            const share = total / count
            const remainder = Number(total % count)
            for (let i = 0; i < entry.spread.monthCount; i++) {
                const allocated = shiftMonth(entry.spread.startMonth, i)
                if (allocated > endMonth) break
                add(
                    allocated,
                    BigInt(0),
                    -share - BigInt(i < remainder ? 1 : 0)
                )
            }
        }
        const start =
            includeHistory && firstMonth < startMonth ? firstMonth : startMonth
        let actual = BigInt(0),
            smoothed = BigInt(0)
        for (const [month, change] of changes) {
            if (month >= start) continue
            actual += change.actual
            smoothed += change.smoothed
        }
        const opening = {
            actual: centsMoney(actual),
            balance: centsMoney(smoothed),
        }
        const points = trendMonths(endMonth, start).map((month) => {
            const change = changes.get(month)
            if (change) {
                actual += change.actual
                smoothed += change.smoothed
            }
            return {
                month,
                actual: centsMoney(actual),
                balance: centsMoney(smoothed),
            }
        })
        return { currency, firstMonth, startMonth, opening, points }
    })
}

export function balancePeriod(
    series: ReturnType<typeof smoothedBalanceHistory>[number],
    mode: "actual" | "smoothed",
    range: "rolling" | "through-month"
) {
    const start = range === "rolling" ? series.startMonth : series.firstMonth
    const index = series.points.findIndex((point) => point.month >= start)
    const field = mode === "actual" ? "actual" : "balance"
    const opening = (series.points[index - 1] ?? series.opening)[field]
    const points = series.points.slice(index).map((point) => ({
        month: point.month,
        balance: point[field],
        value: Number(point[field]),
    }))
    const net = centsMoney(
        moneyCents(points[points.length - 1].balance) - moneyCents(opening)
    )
    return { points, net }
}
