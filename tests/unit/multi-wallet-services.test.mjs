import test from "node:test"
import assert from "node:assert/strict"
import { registerHooks } from "node:module"
const boundary = `data:text/javascript,${encodeURIComponent("export let fixture;export const setFixture=value=>fixture=value;export const prisma={$transaction:async fn=>fixture.run(fn),transactionChange:{findFirst:async()=>null}};")}`
registerHooks({
    resolve(specifier, context, next) {
        const stubs = {
            "server-only": "export {}",
            "@/lib/auth/session":
                "export const requireVerifiedSession=async()=>({user:{id:'owner'}})",
            "@/lib/financial-access":
                "export const lockFinancialAccess=async()=> 'owner';export const financialAccess=async()=>({ownerId:'owner',actorId:'owner'});export const sharedAuditContext=()=>({});",
            "@/lib/recurring-deletion":
                "export const deleteRecurringSelection=()=>{throw Error('Unexpected series deletion')}",
            "@/lib/transfers":
                "export const isTransferReference=()=>false;export const deleteOwnedTransfer=()=>{throw Error('Unexpected transfer')}",
        }
        if (specifier === "@/lib/prisma")
            return { url: boundary, shortCircuit: true }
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
const { Prisma } = await import("../../generated/prisma/client.ts")
const boundaryModule = await import(boundary)
const service = await import("../../src/lib/transactions.ts")
function fixture() {
    let rows = [],
        audits = []
    const wallets = ["bank", "cash", "second"].map((id) => ({
        id,
        walletId: id,
        financialAccountId: "account",
        financialAccount: {
            ownerId: "owner",
            name: "Account",
            archivedAt: null,
        },
        archivedAt: null,
        wallet: {
            name: id,
            currency: "EUR",
            ownerId: "owner",
            archivedAt: null,
        },
    }))
    const shape = (row) =>
        row && {
            ...row,
            entries: row.entries.map((e) => ({
                ...e,
                accountWallet: wallets.find((w) => w.id === e.accountWalletId),
                category: { id: "category", name: "Food", parent: null },
            })),
            changes: audits.filter(
                (a) => a.transactionId === row.id && a.action === "CREATED"
            ),
            occurrence: null,
            expenseSpread: null,
        }
    const clone = () =>
        rows.map((row) => ({
            ...row,
            entries: row.entries.map((e) => ({
                ...e,
                amount: new Prisma.Decimal(e.amount),
            })),
        }))
    const matches = (wallet, where = {}) =>
        (!where.id ||
            (typeof where.id === "string"
                ? wallet.id === where.id
                : where.id.in.includes(wallet.id))) &&
        (!where.financialAccountId ||
            wallet.financialAccountId === where.financialAccountId) &&
        (!where.wallet?.ownerId ||
            wallet.wallet.ownerId === where.wallet.ownerId) &&
        (!where.wallet?.currency ||
            wallet.wallet.currency === where.wallet.currency) &&
        (where.archivedAt !== null || !wallet.archivedAt) &&
        (where.wallet?.archivedAt !== null || !wallet.wallet.archivedAt)
    const flatten = (values) =>
        values.flatMap((v) => (v?.values ? flatten(v.values) : [v]))
    const tx = {
        $queryRaw: async (strings, ...values) =>
            strings.join("").includes("SELECT aw.id, w.currency")
                ? wallets
                      .filter(
                          (w) =>
                              flatten(values).includes(w.id) &&
                              w.financialAccountId === "account" &&
                              w.wallet.ownerId === "owner" &&
                              !w.archivedAt &&
                              !w.wallet.archivedAt
                      )
                      .map((w) => ({ id: w.id, currency: w.wallet.currency }))
                : [],
        accountWallet: {
            findMany: async ({ where }) =>
                wallets.filter((w) => matches(w, where)),
            findFirst: async ({ where }) =>
                wallets.find((w) => matches(w, where)),
        },
        category: {
            findFirst: async () => ({ id: "category", type: "EXPENSE" }),
        },
        transaction: {
            findMany: async ({ where }) =>
                rows
                    .filter(
                        (row) => !where.id?.in || where.id.in.includes(row.id)
                    )
                    .map(shape),
            count: async () => rows.length,
            findUnique: async ({ where }) =>
                shape(
                    rows.find(
                        (row) =>
                            row.createdById ===
                                where.createdById_idempotencyKey.createdById &&
                            row.idempotencyKey ===
                                where.createdById_idempotencyKey.idempotencyKey
                    )
                ),
            findFirst: async ({ where }) =>
                shape(rows.find((row) => row.id === where.id)),
            create: async ({ data }) => {
                const row = {
                    ...data,
                    id: `transaction-${rows.length + 1}`,
                    version: 1,
                    entries: data.entries.create.map((e, i) => ({
                        ...e,
                        id: `entry-${i}`,
                    })),
                }
                rows.push(row)
                return { id: row.id }
            },
            update: async ({ where, data }) => {
                const row = rows.find((r) => r.id === where.id)
                assert.equal(row.version, where.version)
                Object.assign(row, { ...data, version: row.version + 1 })
            },
            updateMany: async ({ where, data }) => {
                const row = rows.find(
                    (r) =>
                        (where.id?.in
                            ? where.id.in.includes(r.id)
                            : r.id === where.id) &&
                        (where.version === undefined ||
                            r.version === where.version)
                )
                if (!row) return { count: 0 }
                Object.assign(row, { ...data, version: row.version + 1 })
                return { count: 1 }
            },
            deleteMany: async ({ where }) => {
                const count = rows.filter((r) =>
                    where.id.in.includes(r.id)
                ).length
                rows = rows.filter((r) => !where.id.in.includes(r.id))
                return { count }
            },
            delete: async ({ where }) => {
                rows = rows.filter((r) => r.id !== where.id)
            },
        },
        ledgerEntry: {
            updateMany: async ({ where, data }) => {
                for (const row of rows)
                    if (
                        where.transactionId?.in?.includes(row.id) ||
                        where.transactionId === row.id
                    )
                        for (const e of row.entries) Object.assign(e, data)
                return { count: 2 }
            },

            deleteMany: async ({ where }) => {
                rows.find((r) => r.id === where.transactionId).entries = []
            },
            createMany: async ({ data }) => {
                if (failLedger) throw Error("Simulated ledger failure")
                for (const e of data)
                    rows.find((r) => r.id === e.transactionId).entries.push({
                        ...e,
                        id: `entry-${e.accountWalletId}`,
                    })
            },
            update: async ({ where, data }) => {
                for (const r of rows) {
                    const e = r.entries.find((e) => e.id === where.id)
                    if (e) Object.assign(e, data)
                }
            },
        },
        transactionChange: {
            findFirst: async () => null,
            createMany: async ({ data }) => audits.push(...data),
            create: async ({ data }) => audits.push(data),
        },
        recurrenceOccurrence: {
            findUnique: async () => null,
            updateMany: async () => {},
        },
        recurrenceRule: {
            findFirst: async () => null,
            updateMany: async () => {},
        },
        expenseSpread: { deleteMany: async () => {} },
    }
    let failLedger = false
    const f = {
        tx,
        wallets,
        get rows() {
            return rows
        },
        get audits() {
            return audits
        },
        set failLedger(v) {
            failLedger = v
        },
        run: async (fn) => {
            const before = clone(),
                saved = [...audits]
            try {
                return await fn(tx)
            } catch (error) {
                rows = before
                audits = saved
                throw error
            }
        },
        balances: () =>
            Object.fromEntries(
                wallets.map((w) => [
                    w.id,
                    rows
                        .filter((r) => r.status === "POSTED")
                        .flatMap((r) => r.entries)
                        .filter((e) => e.accountWalletId === w.id)
                        .reduce(
                            (sum, e) => sum.add(e.amount),
                            new Prisma.Decimal(0)
                        )
                        .toFixed(2),
                ])
            ),
    }
    boundaryModule.setFixture(f)
    return f
}
const input = (extra = {}) => ({
    financialAccountId: "account",
    requestId: "12345678-1234-4123-8123-123456789012",
    name: "Groceries",
    type: "EXPENSE",
    categoryId: "category",
    accountWalletId: "bank",
    amount: "100.00",
    date: "2026-12-06",
    status: "POSTED",
    notes: null,
    allocations: [
        { accountWalletId: "bank", amount: "60.00" },
        { accountWalletId: "cash", amount: "40.00" },
    ],
    ...extra,
})

test("split writes, status changes, edits, collapse and deletion change every wallet atomically", async () => {
    const f = fixture()
    await service.createOwnedTransaction(input())
    assert.deepEqual(f.balances(), {
        bank: "-60.00",
        cash: "-40.00",
        second: "0.00",
    })
    assert.equal(f.rows.length, 1)
    await service.createOwnedTransaction(
        input({ allocations: [...input().allocations].reverse() })
    )
    assert.equal(
        f.rows.length,
        1,
        "reordered retries reuse the original transaction"
    )
    const ref = { financialAccountId: "account", transactionId: f.rows[0].id }
    await service.changeOwnedTransactionStatus({
        ...ref,
        expectedVersion: 1,
        status: "PENDING",
    })
    assert.deepEqual(f.balances(), {
        bank: "0.00",
        cash: "0.00",
        second: "0.00",
    })
    await service.updateOwnedTransaction(
        input({
            allocations: [
                { accountWalletId: "bank", amount: "70" },
                { accountWalletId: "second", amount: "30" },
            ],
        }),
        ref.transactionId,
        2
    )
    assert.deepEqual(f.balances(), {
        bank: "-70.00",
        cash: "0.00",
        second: "-30.00",
    })
    await service.updateOwnedTransaction(
        input({ allocations: [{ accountWalletId: "cash", amount: "100" }] }),
        ref.transactionId,
        3
    )
    assert.equal(f.rows[0].entries.length, 1)
    assert.deepEqual(f.balances(), {
        bank: "0.00",
        cash: "-100.00",
        second: "0.00",
    })
    await service.deleteOwnedTransaction({ ...ref, expectedVersion: 4 })
    assert.equal(f.rows.length, 0)
    assert.equal(f.audits.at(-1).snapshot.amount, "-100.00")
    assert.equal(f.audits.at(-1).snapshot.allocations.length, 1)
})
test("invalid currency, ownership, account and archived allocations reject the entire create", async () => {
    for (const mutation of [
        (w) => (w.wallet.currency = "USD"),
        (w) => (w.wallet.ownerId = "stranger"),
        (w) => (w.financialAccountId = "other"),
        (w) => (w.archivedAt = new Date()),
    ]) {
        const f = fixture()
        mutation(f.wallets[1])
        await assert.rejects(() => service.createOwnedTransaction(input()))
        assert.equal(f.rows.length, 0)
        assert.equal(f.audits.length, 0)
    }
})
test("stale edits and changed-payload retries preserve balances; ledger failure rolls back the full edit", async () => {
    const f = fixture()
    await service.createOwnedTransaction(input())
    const id = f.rows[0].id
    await assert.rejects(
        () =>
            service.createOwnedTransaction(
                input({
                    allocations: [
                        { accountWalletId: "bank", amount: "99" },
                        { accountWalletId: "cash", amount: "1" },
                    ],
                })
            ),
        /already used/
    )
    await assert.rejects(
        () => service.updateOwnedTransaction(input(), id, 9),
        /changed/
    )
    f.failLedger = true
    await assert.rejects(
        () =>
            service.updateOwnedTransaction(
                input({
                    name: "Changed",
                    allocations: [
                        { accountWalletId: "bank", amount: "80" },
                        { accountWalletId: "cash", amount: "20" },
                    ],
                }),
                id,
                1
            ),
        /Simulated/
    )
    assert.equal(f.rows[0].name, "Groceries")
    assert.equal(f.rows[0].version, 1)
    assert.deepEqual(f.balances(), {
        bank: "-60.00",
        cash: "-40.00",
        second: "0.00",
    })
    assert.equal(f.audits.length, 1)
})
test("split income posts positive amounts and Pending income has no balance effect", async () => {
    const f = fixture()
    await service.createOwnedTransaction(
        input({
            type: "INCOME",
            status: "PENDING",
            allocations: [
                { accountWalletId: "bank", amount: "1800" },
                { accountWalletId: "cash", amount: "200" },
            ],
        })
    )
    assert.equal(f.balances().bank, "0.00")
    await service.changeOwnedTransactionStatus({
        financialAccountId: "account",
        transactionId: f.rows[0].id,
        expectedVersion: 1,
        status: "POSTED",
    })
    assert.deepEqual(f.balances(), {
        bank: "1800.00",
        cash: "200.00",
        second: "0.00",
    })
})

const bulk = await import("../../src/lib/bulk-transactions.ts")
const walletDeletion = await import("../../src/lib/wallet-deletion.ts")
const bulkInput = (f) => ({
    accountId: "account",
    requestId: "12345678-1234-4123-8123-123456789012",
    selected: [{ id: f.rows[0].id, version: f.rows[0].version }],
    scope: "ONLY",
    operation: "PENDING",
    targetId: "",
    fx: [],
})
test("bulk status previews every wallet delta and keeps the split while changing one transaction", async () => {
    const f = fixture()
    await service.createOwnedTransaction(input())
    const request = bulkInput(f)
    const preview = await bulk.previewBulkTransactions(request)
    assert.equal(preview.count, 1)
    assert.deepEqual(
        preview.balances.map((e) => e.amount),
        ["60.00", "40.00"]
    )
    await bulk.applyBulkTransactions(request, preview.snapshot, true, true)
    assert.equal(f.rows[0].status, "PENDING")
    assert.equal(f.rows[0].entries.length, 2)
    assert.deepEqual(f.balances(), {
        bank: "0.00",
        cash: "0.00",
        second: "0.00",
    })
})
test("bulk wallet changes reject split transactions before applying any movement", async () => {
    const f = fixture()
    await service.createOwnedTransaction(input())
    await assert.rejects(
        () =>
            bulk.previewBulkTransactions({
                ...bulkInput(f),
                operation: "WALLET",
                targetId: "second",
            }),
        /individual wallet edits/
    )
    assert.equal(f.rows[0].entries.length, 2)
    assert.deepEqual(f.balances(), {
        bank: "-60.00",
        cash: "-40.00",
        second: "0.00",
    })
})
test("wallet deletion identifies linked split transactions and split templates", async () => {
    const f = fixture()
    await service.createOwnedTransaction(input())
    const bank = f.wallets[0]
    f.tx.accountWallet.findFirst = async () => ({
        ...bank,
        wallet: {
            ...bank.wallet,
            id: "bank",
            allocations: [
                { financialAccount: { ownerId: "owner", memberships: [] } },
            ],
        },
    })
    await assert.rejects(
        () =>
            walletDeletion.getOwnedWalletDeletionPreview({
                financialAccountId: "account",
                accountWalletId: "bank",
            }),
        /split transaction.*Groceries/
    )
    f.tx.recurrenceRule.findFirst = async () => ({ name: "Monthly salary" })
    await assert.rejects(
        () =>
            walletDeletion.getOwnedWalletDeletionPreview({
                financialAccountId: "account",
                accountWalletId: "bank",
            }),
        /split recurring template.*Monthly salary/
    )
})

test("bulk category changes and deletion apply once while preserving or removing the complete split", async () => {
    const f = fixture()
    await service.createOwnedTransaction(input())
    const category = {
        ...bulkInput(f),
        operation: "CATEGORY",
        targetId: "category",
    }
    const preview = await bulk.previewBulkTransactions(category)
    await bulk.applyBulkTransactions(category, preview.snapshot, true, true)
    assert.equal(f.rows[0].entries.length, 2)
    assert.deepEqual(
        f.rows[0].entries.map((e) => e.amount.toFixed(2)),
        ["-60.00", "-40.00"]
    )
    const deletion = { ...bulkInput(f), operation: "DELETE" }
    const confirmation = await bulk.previewBulkTransactions(deletion)
    assert.equal(confirmation.count, 1)
    await bulk.applyBulkTransactions(
        deletion,
        confirmation.snapshot,
        true,
        true
    )
    assert.equal(f.rows.length, 0)
})
