import test from "node:test"
import assert from "node:assert/strict"
import { resolveAccountPeriod } from "../../src/lib/account-period.ts"
import {
    transactionPagination,
    transactionPageSizeQuery,
    transactionPageSizeHref,
} from "../../src/lib/transaction-pagination.ts"
import { canonicalWorkspaceRequest } from "../../src/lib/workspace-cache-policy.ts"

const today = "2026-11-29"
const pagination = (query) =>
    transactionPagination(resolveAccountPeriod(query, today), query)
const request = (query, resource = "transactions") =>
    canonicalWorkspaceRequest({ resource, accountId: "account", query }, today)

test("year, all-time and long custom views default to 50 with allowlisted page-size choices", () => {
    for (const period of [
        { view: "year", year: "2026" },
        { view: "all" },
        { view: "custom", from: "2026-01-01", to: "2026-02-01" },
    ]) {
        assert.equal(pagination(period).size, 50)
        assert.equal(pagination(period).unpaginated, false)
        for (const size of ["25", "50", "100", "all"]) {
            const value = pagination({
                ...period,
                pageSize: size,
                before: "before",
                after: "after",
            })
            assert.equal(String(value.size), size)
            assert.equal(value.unpaginated, size === "all")
            assert.equal(value.before, size === "all" ? undefined : "before")
            assert.equal(value.after, size === "all" ? undefined : "after")
        }
        for (const pageSize of [
            "0",
            "1000000",
            "ALL",
            "-1",
            "51",
            ["all", "50"],
        ]) {
            assert.equal(pagination({ ...period, pageSize }).size, 50)
        }
    }
})

test("month and up-to-31-day custom ranges always ignore pagination, including leap days and cross-month ranges", () => {
    for (const query of [
        { view: "month", month: "2026-11" },
        { view: "custom", from: "2026-11-29", to: "2026-11-29" },
        { view: "custom", from: "2026-01-01", to: "2026-01-31" },
        { view: "custom", from: "2026-12-15", to: "2027-01-14" },
        { view: "custom", from: "2024-02-01", to: "2024-02-29" },
        { view: "custom", from: "2026-10-15", to: "2026-11-14" },
    ]) {
        const withPagination = {
            ...query,
            pageSize: "25",
            before: "old",
            after: "new",
        }
        const value = pagination(withPagination)
        assert.equal(value.available, false)
        assert.equal(value.unpaginated, true)
        assert.equal(value.before, undefined)
        assert.equal(value.after, undefined)
        assert.deepEqual(transactionPageSizeQuery(value), {})
        assert.deepEqual(request(withPagination), request(query))
    }
    assert.equal(
        pagination({ view: "custom", from: "2026-01-01", to: "2026-02-01" })
            .unpaginated,
        false
    )
})

test("cache entries isolate 25/50/100/All while full lists drop cursors and activity ignores page size", () => {
    const query = {
        view: "all",
        q: "subscription",
        wallet: "bank",
        status: "POSTED",
    }
    const keys = ["25", "50", "100", "all"].map((pageSize) =>
        JSON.stringify(request({ ...query, pageSize }))
    )
    assert.equal(new Set(keys).size, 4)
    assert.deepEqual(request({ ...query, pageSize: "50" }), request(query))
    assert.deepEqual(
        request({ ...query, pageSize: "all", before: "stale", after: "stale" }),
        request({ ...query, pageSize: "all" })
    )
    for (const pageSize of ["25", "50", "100", "all"]) {
        assert.deepEqual(
            request({ ...query, pageSize, before: "cursor" }, "activity"),
            request(query, "activity")
        )
    }
})

test("changing page size resets both cursors and preserves the period and all filters", () => {
    const query = {
        view: "year",
        year: "2025",
        q: "Annual subscription",
        wallet: ["bank", "cash"],
        category: ["one", "two"],
        type: "EXPENSE",
        status: "POSTED",
        before: "old",
        after: "new",
        pageSize: "25",
    }
    const url = new URL(
        transactionPageSizeHref("/transactions", query, "all"),
        "https://fixture.invalid"
    )
    assert.equal(url.searchParams.get("pageSize"), "all")
    assert.equal(url.searchParams.has("before"), false)
    assert.equal(url.searchParams.has("after"), false)
    assert.equal(url.searchParams.get("q"), query.q)
    assert.deepEqual(url.searchParams.getAll("wallet"), query.wallet)
    assert.deepEqual(url.searchParams.getAll("category"), query.category)
    assert.equal(url.searchParams.get("year"), "2025")
    assert.equal(url.searchParams.get("type"), "EXPENSE")
    assert.equal(url.searchParams.get("status"), "POSTED")
    assert.equal(
        new URL(
            transactionPageSizeHref("/transactions", query, 50),
            url
        ).searchParams.has("pageSize"),
        false
    )
})
