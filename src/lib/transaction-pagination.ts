import type { AccountPeriod } from "./account-period.ts"
import type { TransactionQuery } from "./transaction-filters.ts"

export const transactionPageSizes = [25, 50, 100, "all"] as const
export type TransactionPageSize = (typeof transactionPageSizes)[number]

export function transactionPagination(
    period: AccountPeriod,
    query: TransactionQuery = {}
) {
    // Every calendar month fits in 31 days; short custom ranges may cross month boundaries.
    const days =
        period.view === "custom"
            ? (Date.parse(`${period.to}T00:00:00Z`) -
                  Date.parse(`${period.from}T00:00:00Z`)) /
                  86_400_000 +
              1
            : 0
    const available =
        period.view === "year" ||
        period.view === "all" ||
        (period.view === "custom" && days > 31)
    const requested = query.pageSize
    const size: TransactionPageSize = !available
        ? "all"
        : requested === "all"
          ? "all"
          : requested === "25"
            ? 25
            : requested === "100"
              ? 100
              : 50
    const unpaginated = size === "all"
    const cursor = (key: "before" | "after") =>
        !unpaginated && typeof query[key] === "string"
            ? query[key].slice(0, 512) || undefined
            : undefined
    return {
        available,
        size,
        unpaginated,
        pageSize: size === "all" ? 50 : size,
        before: cursor("before"),
        after: cursor("after"),
    }
}

export function transactionPageSizeQuery(
    pagination: ReturnType<typeof transactionPagination>
): Record<string, string> {
    return pagination.available && pagination.size !== 50
        ? { pageSize: String(pagination.size) }
        : {}
}

/** Changing the page size always restarts the same filtered period at its first page. */
export function transactionPageSizeHref(
    basePath: string,
    query: TransactionQuery,
    size: TransactionPageSize
) {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) {
        if (["before", "after", "pageSize"].includes(key)) continue
        if (Array.isArray(value))
            for (const item of value) params.append(key, item)
        else if (typeof value === "string" && value) params.set(key, value)
    }
    if (size !== 50) params.set("pageSize", String(size))
    return `${basePath}?${params}`
}
