import test from "node:test"
import assert from "node:assert/strict"
import { registerHooks } from "node:module"

// Exercise the real reader with an inert database boundary; no production connection is loaded.
const source = `
export const queries=[];
export let rows=[];
export function reset(values){rows=values;queries.length=0;}
export const prisma={$transaction:async fn=>fn({transaction:{findMany:async query=>{
    queries.push(query);return query.take===undefined?rows:rows.slice(0,query.take);
}}})};`
const database = `data:text/javascript,${encodeURIComponent(source)}`
const stubs = {
    "server-only": "export {}",
    "@/lib/financial-access":
        "export const financialAccess=async()=>({ownerId:'owner'});export const lockFinancialAccess=()=>{};export const sharedAuditContext=()=>({});",
    "@/lib/auth/session":
        "export const requireVerifiedSession=()=>{throw Error('Unexpected authentication call')};",
    "@/lib/recurrence-engine":
        "export const createRuleForTransaction=()=>{};export const updateSeries=()=>{};",
    "@/lib/recurring-deletion": "export const deleteRecurringSelection=()=>{};",
    "@/lib/transfer-core": "export const movementInclude={};",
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
const rows = Array.from({ length: 125 }, (_, index) => ({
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

test("the reader honors 25/50/100 and fetches one extra row to decide whether an older page exists", async () => {
    for (const pageSize of [25, 50, 100]) {
        mock.reset(rows)
        const result = await listOwnedAccountTransactions(
            "account",
            undefined,
            { q: "Fixture", status: "POSTED" },
            { pageSize }
        )
        assert.equal(mock.queries[0].take, pageSize + 1)
        assert.equal(result.transactions.length, pageSize)
        assert.ok(result.nextCursor)
        assert.equal(result.previousCursor, null)
        assert.equal(
            mock.queries[0].where.entries.some.financialAccountId,
            "account"
        )
        assert.equal(mock.queries[0].where.status, "POSTED")
    }
})

test("an unpaginated read ignores both cursors and returns the entire matching result", async () => {
    mock.reset(rows)
    const cursor = Buffer.from(
        JSON.stringify({ v: 2, id: "anchor", date: "2025-01-01T00:00:00Z" })
    ).toString("base64url")
    const result = await listOwnedAccountTransactions(
        "account",
        cursor,
        {},
        { pageSize: 25, unpaginated: true, after: cursor }
    )
    assert.equal(mock.queries[0].take, undefined)
    assert.equal(mock.queries[0].where.AND, undefined)
    assert.deepEqual(mock.queries[0].orderBy, [
        { occurredAt: "desc" },
        { id: "desc" },
    ])
    assert.equal(result.transactions.length, 125)
    assert.equal(result.previousCursor, null)
    assert.equal(result.nextCursor, null)
})

test("default and unsupported sizes are bounded at 50, and a complete last page has no older cursor", async () => {
    for (const options of [{}, { pageSize: 1_000_000 }]) {
        mock.reset(rows)
        const result = await listOwnedAccountTransactions(
            "account",
            undefined,
            {},
            options
        )
        assert.equal(mock.queries[0].take, 51)
        assert.equal(result.transactions.length, 50)
    }
    mock.reset(rows.slice(0, 25))
    const result = await listOwnedAccountTransactions(
        "account",
        undefined,
        {},
        { pageSize: 25 }
    )
    assert.equal(result.transactions.length, 25)
    assert.equal(result.nextCursor, null)
})
