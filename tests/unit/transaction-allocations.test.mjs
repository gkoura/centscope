import test from "node:test"
import assert from "node:assert/strict"
import {
    allocationsOf,
    allocationTotal,
    normalizeAllocations,
    sameAllocations,
} from "../../src/lib/transaction-allocations.ts"
import { validateTransactionInput } from "../../src/lib/transaction-input.ts"
import { transactionCopy } from "../../src/lib/transaction-duplicate.ts"
import {
    transactionSeriesChanges,
    applyTransactionSeriesChanges,
} from "../../src/lib/recurrence-edit.ts"

const allocations = [
    { accountWalletId: "bank", amount: "1800.00" },
    { accountWalletId: "cash", amount: "200.00" },
]
const base = {
    financialAccountId: "account",
    requestId: "12345678-1234-4123-8123-123456789012",
    name: "Salary",
    type: "INCOME",
    status: "POSTED",
    date: "2026-12-01",
    notes: "",
    categoryId: "salary",
    accountWalletId: "bank",
    amount: "2000.00",
}
function form(rows = allocations) {
    const result = new FormData()
    for (const [key, value] of Object.entries(base)) result.set(key, value)
    result.set("allocations", JSON.stringify(rows))
    return result
}

test("split input normalizes localized amounts and computes its own exact total", () => {
    const input = form([
        { accountWalletId: "bank", amount: "1800,01" },
        { accountWalletId: "cash", amount: "199.99" },
    ])
    input.set("amount", "99999.00")
    const { data } = validateTransactionInput(input)
    assert.equal(data.amount, "2000.00")
    assert.equal(data.allocations[0].amount, "1800.01")
    assert.equal(
        allocationTotal(
            normalizeAllocations([
                { accountWalletId: "a", amount: "0.01" },
                { accountWalletId: "b", amount: "0.02" },
            ])
        ),
        "0.03"
    )
})
test("split input rejects duplicate wallets, bad shapes, missing wallets, nonpositive amounts and total overflow", () => {
    for (const value of [
        null,
        [],
        {},
        [
            { accountWalletId: "bank", amount: "1" },
            { accountWalletId: "bank", amount: "2" },
        ],
        [{ accountWalletId: "", amount: "1" }],
        [{ accountWalletId: "a", amount: "0" }],
        [{ accountWalletId: "a", amount: "-1" }],
        [{ accountWalletId: "a", amount: "0.001" }],
        [{ accountWalletId: "a", amount: 10 }],
        [
            { accountWalletId: "a", amount: "9999999999999999.99" },
            { accountWalletId: "b", amount: "0.01" },
        ],
    ]) {
        assert.ok(
            validateTransactionInput(form(value)).errors?.allocations,
            JSON.stringify(value)
        )
    }
    const invalid = form()
    invalid.set("allocations", "invalid json")
    assert.ok(validateTransactionInput(invalid).errors.allocations)
})
test("legacy single-wallet forms and copies remain compatible", () => {
    const input = form()
    input.delete("allocations")
    const result = validateTransactionInput(input)
    assert.equal(result.data.allocations, undefined)
    assert.deepEqual(allocationsOf(result.data), [
        { accountWalletId: "bank", amount: "2000.00" },
    ])
    assert.equal(
        sameAllocations(
            { ...base, allocations },
            { ...base, allocations: [...allocations].reverse() }
        ),
        true
    )
})
test("duplicating a split copies independent wallet amounts", () => {
    const copy = transactionCopy(
        { ...base, allocations, spread: null },
        "2026-12-06"
    )
    assert.deepEqual(copy.allocations, allocations)
    assert.notEqual(copy.allocations, allocations)
    assert.notEqual(copy.allocations[0], allocations[0])
    assert.equal(copy.date, "2026-12-06")
})
test("series metadata edits preserve individual splits, while a changed split replaces the allocation field", () => {
    const saved = { ...base, notes: null, allocations, spread: null }
    const renamed = transactionSeriesChanges(saved, {
        ...saved,
        name: "New salary",
    })
    assert.deepEqual(renamed, { name: "New salary" })
    const individual = {
        ...saved,
        allocations: [
            { accountWalletId: "bank", amount: "1500.00" },
            { accountWalletId: "cash", amount: "500.00" },
        ],
    }
    assert.deepEqual(
        applyTransactionSeriesChanges(individual, renamed, base.date)
            .allocations,
        individual.allocations
    )
    const changed = transactionSeriesChanges(saved, {
        ...saved,
        allocations: [
            { accountWalletId: "bank", amount: "1900.00" },
            { accountWalletId: "cash", amount: "100.00" },
        ],
    })
    assert.deepEqual(Object.keys(changed), ["allocations"])
    const after = applyTransactionSeriesChanges(individual, changed, base.date)
    assert.equal(after.amount, "2000.00")
    assert.deepEqual(after.allocations, changed.allocations)
    const single = transactionSeriesChanges(saved, {
        ...saved,
        allocations: [{ accountWalletId: "cash", amount: "2000.00" }],
    })
    assert.equal(
        applyTransactionSeriesChanges(saved, single, base.date).accountWalletId,
        "cash"
    )
})
