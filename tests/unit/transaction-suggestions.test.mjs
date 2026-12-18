import test from "node:test"
import assert from "node:assert/strict"
import {
    indexSuggestions,
    matchSuggestions,
} from "../../src/lib/transaction-suggestions.ts"

const categories = [
    { id: "food", type: "EXPENSE", name: "Food", parentId: null },
    { id: "coffee", type: "EXPENSE", name: "Coffee", parentId: "food" },
    { id: "pay", type: "INCOME", name: "Salary", parentId: null },
]
const item = (name, categoryId = "food", type = "EXPENSE") => ({
    name,
    id: name + categoryId,
    type,
    categoryId,
})
function search(items, query) {
    return matchSuggestions(
        indexSuggestions(items, categories, "EXPENSE"),
        query,
        "EXPENSE"
    )
}

test("old exact and typo matches outrank hundreds of newer partial names", () => {
    const history = [
        ...Array.from({ length: 600 }, (_, i) => item("Coffee shop " + i)),
        item("Coffee"),
    ]
    for (const query of ["coffee", "cofee", "cofffe", "cofefe"]) {
        const matches = search(history, query)
        assert.equal(matches[0].name, "Coffee")
        assert.ok(matches.length <= 12)
    }
})

test("partial and reordered words match across punctuation, spacing, accents and Greek case", () => {
    const history = [
        item("Café — Athens"),
        item("Καφές Λιμάνι"),
        item("Super-Market"),
        item("A+B"),
    ]
    for (const query of [
        "ath caf",
        "CAFE athens",
        "athnes cafe",
        "afé ath",
        "cafeathens",
    ]) {
        assert.equal(search(history, query)[0].name, "Café — Athens")
    }
    assert.equal(search(history, "λιμανι ΚΑΦΕΣ")[0].name, "Καφές Λιμάνι")
    assert.equal(search(history, "supermarket")[0].name, "Super-Market")
    assert.equal(search(history, "a+b")[0].name, "A+B")
    assert.deepEqual(search(history, "  "), [])
    assert.deepEqual(search(history, "unrelated"), [])
})
test("category matches prefer the selected type and keep distinct reusable alternatives", () => {
    const history = [
        item("Cafe", "pay", "INCOME"),
        item("Cafe", "archived"),
        item("Cafe", "coffee"),
        item("Cafe"),
    ]
    const matches = search(history, "Cafe")
    assert.deepEqual(
        matches.map((m) => m.categoryLabel),
        ["Food / Coffee", "Food"]
    )
    assert.equal(matches[0].categoryId, "food")
    assert.equal(matches[0].subcategoryId, "coffee")
    for (const entry of [
        item("Old salary", "pay", "INCOME"),
        item("Old name", "archived"),
        item("Old uncategorized", null),
    ]) {
        const [match] = search([entry], "old")
        assert.equal(match.categoryId, null)
        assert.equal(match.subcategoryId, null)
    }
})

test("category alternatives reuse the newest same-name wallet split for their type", () => {
    const split = [
        { accountWalletId: "bank", amount: "18.25" },
        { accountWalletId: "cash", amount: "1.01" },
    ]
    const history = [
        {
            ...item("Coffee", "pay", "INCOME"),
            allocations: [{ accountWalletId: "other", amount: "50.00" }],
        },
        { ...item("COFFEE", "coffee"), allocations: split },
        {
            ...item("Coffee", "food"),
            allocations: [{ accountWalletId: "cash", amount: "5.00" }],
        },
    ]
    const matches = search(history, "coff")
    assert.equal(matches.length, 2)
    for (const match of matches) assert.deepEqual(match.allocations, split)
})
