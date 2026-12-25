import test from "node:test"
import assert from "node:assert/strict"
import { registerHooks } from "node:module"

// Exercise the real reader with an inert database boundary; no production connection is loaded.
const source = `
export const queries=[];
export let rows=[];
export function reset(values){rows=values;queries.length=0;}
export const budgetQueries=[];
export const prisma={$transaction:async fn=>fn({
    transaction:{findMany:async query=>{queries.push(query);return query.take===undefined?rows:rows.slice(0,query.take);}},
    recurringBudget:{findFirst:async query=>({id:"budget",name:"Fixture budget",currency:"EUR",recurrence:"MONTHLY",allCategories:true,includeUncategorized:true,categorySelections:[]})},
    ledgerEntry:{findMany:async query=>{budgetQueries.push(query);return rows.flatMap(transaction=>transaction.entries.map(entry=>({...entry,transaction})));}}
})};`
const database = `data:text/javascript,${encodeURIComponent(source)}`
const stubs = {
    "server-only": "export {}",
    "@/lib/financial-access":
        "export const financialAccess=async()=>({ownerId:'owner'});export const lockFinancialAccess=()=>{};export const sharedAuditContext=()=>({});",
    "@/lib/auth/session":
        "export const requireVerifiedSession=()=>{throw Error('Unexpected authentication call')};",
    "@/lib/recurrence-engine":
        "export const createRuleForTransaction=()=>{};export const updateSeries=()=>{};export const updateRuleSchedule=()=>{};export const ruleInput=()=>({});export const repeatEndingChanged=()=>false;",
    "@/lib/recurring-deletion": "export const deleteRecurringSelection=()=>{};",
    "@/lib/transfer-core":
        "export const movementInclude={};export const lockAllocations=()=>{};",
    "@/lib/transfers":
        "export const isTransferReference=()=>{};export const deleteOwnedTransfer=()=>{};",
}
registerHooks({
    resolve(specifier, context, next) {
        if (specifier === "@/lib/prisma")
            return { url: database, shortCircuit: true }
        if (stubs[specifier])
            return {
                url: `data:text/javascript,${encodeURIComponent(stubs[specifier])}`,
                shortCircuit: true,
            }
        if (specifier.startsWith("@/generated/"))
            return next(
                new URL(
                    `../../generated/${specifier.slice(12)}.ts`,
                    import.meta.url
                ).href,
                context
            )
        if (specifier.startsWith("@/"))
            return next(
                new URL(`../../src/${specifier.slice(2)}.ts`, import.meta.url)
                    .href,
                context
            )
        return next(specifier, context)
    },
})
const mock = await import(database)
const { Prisma } = await import("../../generated/prisma/client.ts")
const { listOwnedAccountTransactions } =
    await import("../../src/lib/transactions.ts")
const rows = Array.from({ length: 1200 }, (_, index) => ({
    id: `transaction-${String(index).padStart(3, "0")}`,
    name: "Fixture",
    type: "EXPENSE",
    status: "POSTED",
    notes: null,
    version: 1,
    occurredAt: new Date("2026-11-29T00:00:00Z"),
    expenseSpread: null,
    occurrence: null,
    entries: [
        {
            financialAccountId: "account",
            accountWalletId: "bank",
            amount: new Prisma.Decimal("-10"),
            category: null,
            accountWallet: {
                wallet: { ownerId: "owner", name: "Bank", currency: "EUR" },
                financialAccount: { ownerId: "owner", name: "Fixture account" },
            },
        },
    ],
}))

test("transaction history returns all 1,200 matching rows with filters and account ownership intact", async () => {
    mock.reset(rows)
    const result = await listOwnedAccountTransactions("account", {
        q: "Fixture",
        status: "POSTED",
        wallet: "bank",
        type: "EXPENSE",
        from: "2026-01-01",
        to: "2026-11-30",
    })
    const query = mock.queries[0]
    assert.equal(query.take, undefined)
    assert.equal(query.skip, undefined)
    assert.equal(query.where.AND, undefined)
    assert.deepEqual(query.orderBy, [{ occurredAt: "desc" }, { id: "desc" }])
    assert.equal(query.where.entries.some.financialAccountId, "account")
    assert.equal(query.where.entries.some.accountWallet.wallet.ownerId, "owner")
    assert.deepEqual(query.where.entries.some.accountWalletId.in, ["bank"])
    assert.equal(query.where.status, "POSTED")
    assert.equal(query.where.type, "EXPENSE")
    assert.equal(query.where.OR[0].name.contains, "Fixture")
    assert.equal(
        query.where.occurredAt.gte.toISOString(),
        "2026-01-01T00:00:00.000Z"
    )
    assert.equal(
        query.where.occurredAt.lt.toISOString(),
        "2026-12-01T00:00:00.000Z"
    )
    assert.equal(result.transactions.length, 1200)
    assert.equal(result.transactions.at(-1).id, rows.at(-1).id)
    assert.equal(result.transactions[0].amount, "-10.00")
    assert.equal(result.transactions[0].canChangeStatus, true)
})

test("transaction history preserves read-only cards for archived wallets", async () => {
    const row = structuredClone({ ...rows[0], entries: [] })
    row.entries = [
        {
            ...rows[0].entries[0],
            accountWallet: {
                ...rows[0].entries[0].accountWallet,
                archivedAt: new Date(),
            },
        },
    ]
    mock.reset([row])
    const result = await listOwnedAccountTransactions("account")
    assert.equal(result.transactions.length, 1)
    assert.equal(result.transactions[0].canChangeStatus, false)
})

const { getBudgetTransactions } =
    await import("../../src/lib/budget-reading.ts")
test("budget details return all contributing cards with matching amounts, permissions and source details", async () => {
    mock.reset(rows)
    const actual = await getBudgetTransactions(
        "account",
        "budget",
        "2026-11-29",
        "actual"
    )
    const query = mock.budgetQueries.at(-1)
    assert.equal(query.where.financialAccountId, "account")
    assert.equal(query.where.transaction.type, "EXPENSE")
    assert.equal(query.where.transaction.status, "POSTED")
    assert.equal(query.take, undefined)
    assert.equal(actual.count, 1200)
    assert.equal(actual.transactions.length, 1200)
    assert.equal(actual.total, "12000.00")
    const row = actual.transactions.at(-1)
    assert.equal(row.id, rows.at(-1).id)
    assert.equal(row.amount, "-10.00")
    assert.equal(row.contribution, "10.00")
    assert.equal(row.walletName, "Bank")
    assert.equal(row.canChangeStatus, true)
    assert.equal(row.version, 1)
    assert.equal(row.status, "POSTED")

    const spread = {
        ...rows[0],
        occurredAt: new Date("2026-10-10T00:00:00Z"),
        notes: "Source payment",
        expenseSpread: { startMonth: "2026-10", monthCount: 2 },
        occurrence: {
            ruleId: "repeat",
            rule: {
                frequency: "MONTHLY",
                interval: 2,
                startsAt: new Date("2026-10-10T00:00:00Z"),
                endsAt: null,
                endAfter: 6,
                pausedAt: new Date("2026-11-02T00:00:00Z"),
                stoppedAt: null,
            },
        },
    }
    mock.reset([spread])
    const smoothed = await getBudgetTransactions(
        "account",
        "budget",
        "2026-11-29",
        "smoothed"
    )
    assert.equal(smoothed.transactions[0].amount, "-10.00")
    assert.equal(smoothed.transactions[0].contribution, "5.00")
    assert.equal(smoothed.transactions[0].allocations.length, 1)
    assert.equal(smoothed.transactions[0].date, "2026-10-10")
    assert.equal(smoothed.transactions[0].notes, "Source payment")
    const history = await listOwnedAccountTransactions("account")
    assert.deepEqual(smoothed.transactions[0].occurrence, {
        ruleId: "repeat",
        frequency: "MONTHLY",
        interval: 2,
        startsOn: "2026-10-10",
        endsOn: null,
        endAfter: 6,
        paused: true,
        stopped: false,
    })
    assert.deepEqual(
        history.transactions[0].occurrence,
        smoothed.transactions[0].occurrence
    )
    assert.deepEqual(
        history.transactions[0].expenseSpread,
        spread.expenseSpread
    )
    const selected = mock.queries.at(-1).include.occurrence.select.rule.select
    assert.equal(selected.frequency, true)
    assert.equal(selected.notes, undefined)
    assert.equal(selected.amount, undefined)
})

test("split history shows selected shares once and keeps the full authorized breakdown", async () => {
    const split = {
        ...rows[0],
        entries: [
            { ...rows[0].entries[0], amount: new Prisma.Decimal("-60") },
            {
                ...rows[0].entries[0],
                accountWalletId: "cash",
                amount: new Prisma.Decimal("-40"),
                accountWallet: {
                    ...rows[0].entries[0].accountWallet,
                    wallet: { ownerId: "owner", name: "Cash", currency: "EUR" },
                },
            },
        ],
    }
    mock.reset([split])
    for (const [wallet, expected] of [
        ["bank", "-60.00"],
        ["cash", "-40.00"],
        ["bank,cash", "-100.00"],
        [undefined, "-100.00"],
    ]) {
        const result = await listOwnedAccountTransactions("account", { wallet })
        assert.equal(result.transactions.length, 1)
        const row = result.transactions[0]
        assert.equal(row.amount, expected)
        assert.equal(row.totalAmount, "-100.00")
        assert.equal(row.walletAllocations.length, 2)
        assert.equal(row.isSplit, true)
    }
})

test("split budget details group before spreading and count one transaction", async () => {
    const split = {
        ...rows[0],
        expenseSpread: { startMonth: "2026-11", monthCount: 2 },
        entries: [
            { ...rows[0].entries[0], amount: new Prisma.Decimal("-0.01") },
            {
                ...rows[0].entries[0],
                accountWalletId: "cash",
                amount: new Prisma.Decimal("-0.01"),
                accountWallet: {
                    ...rows[0].entries[0].accountWallet,
                    wallet: { ownerId: "owner", name: "Cash", currency: "EUR" },
                },
            },
        ],
    }
    mock.reset([split])
    const { getBudgetTransactions } =
        await import("../../src/lib/budget-reading.ts")
    const november = await getBudgetTransactions(
        "account",
        "budget",
        "2026-11-29",
        "smoothed"
    )
    const december = await getBudgetTransactions(
        "account",
        "budget",
        "2026-12-01",
        "smoothed"
    )
    assert.equal(november.count, 1)
    assert.equal(december.count, 1)
    assert.equal(november.total, "0.01")
    assert.equal(december.total, "0.01")
    assert.equal(november.transactions[0].originalAmount, "0.02")
    assert.equal(november.transactions[0].walletAllocations.length, 2)
    assert.equal(november.transactions[0].allocations.length, 1)
})
