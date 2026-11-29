import test from "node:test"
import assert from "node:assert/strict"
import {
    transactionSeriesChanges,
    applyTransactionSeriesChanges,
    spreadForOccurrence,
} from "../../src/lib/recurrence-edit.ts"
import { validateTransactionInput } from "../../src/lib/transaction-input.ts"

const original = {
    name: "Subscription",
    type: "EXPENSE",
    status: "POSTED",
    notes: null,
    amount: "33.99",
    categoryId: "subscriptions",
    accountWalletId: "bank",
    date: "2025-11-28",
    spread: null,
}
const input = (extra = {}) => ({
    ...original,
    financialAccountId: "account",
    requestId: "6fde415d-23ec-453e-b24c-65c8cd005bf0",
    ...extra,
})

test("adding a spread to an existing series preserves pending status and individual details", () => {
    const changes = transactionSeriesChanges(
        original,
        input({ spread: { startMonth: "2025-12", monthCount: 12 } })
    )
    assert.deepEqual(Object.keys(changes), ["spread"])
    const next = {
        ...original,
        date: "2026-11-28",
        status: "PENDING",
        name: "Renamed copy",
        amount: "39.99",
        notes: "Individual note",
        accountWalletId: "cash",
    }
    assert.deepEqual(
        applyTransactionSeriesChanges(next, changes, original.date),
        {
            ...next,
            spread: { startMonth: "2026-12", monthCount: 12 },
        }
    )
})

test("unrelated edits preserve each occurrence's own spread and status", () => {
    const before = {
        ...original,
        spread: { startMonth: "2025-11", monthCount: 12 },
    }
    const changes = transactionSeriesChanges(
        before,
        input({ ...before, name: "New name" })
    )
    assert.deepEqual(changes, { name: "New name" })
    const next = {
        ...original,
        date: "2027-11-28",
        status: "PENDING",
        spread: { startMonth: "2027-12", monthCount: 6 },
    }
    assert.deepEqual(
        applyTransactionSeriesChanges(next, changes, before.date),
        { ...next, name: "New name" }
    )
})

test("removing a spread, changing status and changing amount produce independent patches", () => {
    const before = {
        ...original,
        spread: { startMonth: "2025-11", monthCount: 12 },
    }
    assert.deepEqual(transactionSeriesChanges(before, input()), {
        spread: null,
    })
    assert.deepEqual(
        transactionSeriesChanges(original, input({ status: "PENDING" })),
        { status: "PENDING" }
    )
    assert.deepEqual(
        transactionSeriesChanges(
            original,
            input({ amount: "9999999999999999.99" })
        ),
        { amount: "9999999999999999.99" }
    )
})

test("an existing spread can be explicitly reapplied without copying unrelated overrides", () => {
    const before = {
        ...original,
        name: "Individual name",
        spread: { startMonth: "2025-11", monthCount: 12 },
    }
    assert.deepEqual(transactionSeriesChanges(before, input(before)), {})
    const changes = transactionSeriesChanges(
        before,
        input({ ...before, applySpreadToSeries: true })
    )
    assert.deepEqual(changes, { spread: before.spread })
    assert.deepEqual(
        applyTransactionSeriesChanges(
            { ...original, date: "2026-11-28", status: "PENDING" },
            changes,
            before.date
        ),
        {
            ...original,
            date: "2026-11-28",
            status: "PENDING",
            spread: { startMonth: "2026-11", monthCount: 12 },
        }
    )
})

test("income conversion clears spreads while spread rebasing rejects invalid year boundaries", () => {
    const changes = transactionSeriesChanges(
        original,
        input({ type: "INCOME", categoryId: "income" })
    )
    assert.equal(
        applyTransactionSeriesChanges(
            { ...original, spread: { startMonth: "2025-11", monthCount: 12 } },
            changes,
            original.date
        ).spread,
        null
    )
    assert.deepEqual(
        spreadForOccurrence(
            { startMonth: "2025-10", monthCount: 12 },
            original.date,
            "2026-01-28"
        ),
        { startMonth: "2025-12", monthCount: 12 }
    )
    assert.throws(
        () =>
            spreadForOccurrence(
                { startMonth: "2025-11", monthCount: 12 },
                original.date,
                "9999-12-28"
            ),
        /outside supported dates/
    )
})

test("recurring form edits require an explicit scope while standalone forms keep their behavior", () => {
    const form = new FormData()
    for (const [key, value] of Object.entries(input()))
        if (value !== null) form.set(key, String(value))
    assert.ok(validateTransactionInput(form).data)
    form.set("expectedRuleVersion", "3")
    assert.ok(validateTransactionInput(form).errors.editScope)
    form.set("editScope", "")
    assert.ok(validateTransactionInput(form).errors.editScope)
    form.set("editScope", "ONLY")
    assert.equal(validateTransactionInput(form).data.editScope, "ONLY")
    form.set("editScope", "ALL")
    assert.ok(validateTransactionInput(form).errors.editScope)
    form.set("seriesConfirmed", "yes")
    form.set("applySpreadToSeries", "on")
    assert.equal(validateTransactionInput(form).data.applySpreadToSeries, true)
    form.set("editScope", "ONLY")
    assert.equal(
        validateTransactionInput(form).data.applySpreadToSeries,
        undefined
    )
})
