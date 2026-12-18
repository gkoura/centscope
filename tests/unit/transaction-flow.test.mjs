import test from "node:test"
import assert from "node:assert/strict"
import {
    activityFilters,
    parseTransactionFilters,
} from "../../src/lib/transaction-filters.ts"

test("flow filters narrow the list while keeping both period totals available", () => {
    for (const type of ["INCOME", "EXPENSE"]) {
        const filters = parseTransactionFilters({
            type,
            wallet: "bank,cash",
            q: "travel",
            status: "PENDING",
            to: "2026-12-31",
        })
        assert.deepEqual(activityFilters(filters), {
            ...filters,
            type: undefined,
        })
        assert.equal(filters.type, type)
    }
    for (const type of ["TRANSFER", "OPENING_BALANCE"]) {
        assert.equal(activityFilters({ type }).type, type)
    }
})
