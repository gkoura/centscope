import test from "node:test"
import assert from "node:assert/strict"
import { registerHooks } from "node:module"

// Load the real service with an inert audit context and an in-memory transaction client.
// No database client, credentials, network, or application session is used.
registerHooks({
    resolve(specifier, context, next) {
        if (specifier === "server-only")
            return { url: "data:text/javascript,export {}", shortCircuit: true }
        if (specifier === "@/lib/financial-access")
            return {
                url: "data:text/javascript,export const sharedAuditContext=()=>({})",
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

const {
    updateSeries,
    templateSpread,
    RecurrenceError,
    createRuleForTransaction,
} = await import("../../src/lib/recurrence-engine.ts")
const { Prisma } = await import("../../generated/prisma/client.ts")

test("new repeat templates calculate a finite spread offset from a full transaction date", async () => {
    let created
    const f = fixture()
    const tx = {
        recurrenceRule: {
            create: async ({ data }) => {
                created = data
                return { id: "new-series" }
            },
            findFirst: async () => null,
        },
    }
    await createRuleForTransaction(
        tx,
        f.input(0, { spread: { startMonth: "2025-12", monthCount: 12 } }),
        "original",
        "actor"
    )
    assert.equal(created.spreadMonthCount, 12)
    assert.equal(created.spreadMonthOffset, 1)
    assert.deepEqual(templateSpread(created, "2026-11-28"), {
        startMonth: "2026-12",
        monthCount: 12,
    })
})

function fixture() {
    const rule = {
        id: "series",
        version: 4,
        type: "EXPENSE",
        name: "Subscription",
        notes: null,
        amount: new Prisma.Decimal("33.99"),
        sourceId: "bank",
        categoryId: "category",
        frequency: "YEARLY",
        interval: 1,
        timezone: "Europe/Athens",
        startsAt: new Date("2025-11-28T00:00:00Z"),
        endsAt: null,
        endAfter: null,
        spreadMonthCount: null,
        spreadMonthOffset: 0,
        stoppedAt: null,
    }
    const wallet = {
        id: "bank",
        wallet: { ownerId: "owner", currency: "EUR", archivedAt: null },
    }
    const category = { id: "category", type: "EXPENSE" }
    const rows = [2025, 2026, 2027].map((year, index) => ({
        id: `copy-${year}`,
        name: index === 0 ? "Original name" : "Subscription",
        type: "EXPENSE",
        notes: index === 2 ? "Individual note" : null,
        version: 1,
        status: index === 2 ? "PENDING" : "POSTED",
        occurredAt: new Date(`${year}-11-28T00:00:00Z`),
        expenseSpread: null,
        occurrence: {
            ruleId: rule.id,
            scheduledFor: new Date(`${year}-11-28T00:00:00Z`),
            rule,
        },
        entries: [
            {
                amount: new Prisma.Decimal(index === 2 ? "-39.99" : "-33.99"),
                categoryId: "category",
                accountWalletId: "bank",
                financialAccountId: "account",
                accountWallet: wallet,
            },
        ],
    }))
    const writes = {
        transactions: [],
        ledger: [],
        spreadDeletes: [],
        spreads: [],
        audits: [],
        rules: [],
    }
    let selectedId = rows[0].id
    const tx = {
        transaction: {
            findFirst: async () => rows.find((row) => row.id === selectedId),
            findMany: async ({ where }) =>
                rows.filter(
                    (row) =>
                        !where.occurrence.scheduledFor ||
                        row.occurrence.scheduledFor >=
                            where.occurrence.scheduledFor.gte
                ),
            updateMany: async (args) => writes.transactions.push(args),
        },
        accountWallet: { findFirst: async () => wallet },
        category: {
            findFirst: async () => category,
        },
        ledgerEntry: { updateMany: async (args) => writes.ledger.push(args) },
        expenseSpread: {
            deleteMany: async (args) => writes.spreadDeletes.push(args),
            createMany: async ({ data }) => writes.spreads.push(...data),
        },
        transactionChange: {
            createMany: async ({ data }) => writes.audits.push(...data),
        },
        recurrenceOccurrence: { findFirst: async () => rows.at(-1).occurrence },
        recurrenceRule: {
            update: async ({ data }) => writes.rules.push(data),
            findFirst: async () => null,
        },
    }
    const input = (index = 0, extra = {}) => {
        selectedId = rows[index].id
        const row = rows[index]
        return {
            financialAccountId: "account",
            requestId: "unused",
            type: row.type,
            name: row.name,
            status: row.status,
            notes: row.notes,
            amount: row.entries[0].amount.abs().toFixed(2),
            accountWalletId: "bank",
            categoryId: "category",
            date: row.occurredAt.toISOString().slice(0, 10),
            repeat: {
                frequency: "YEARLY",
                interval: 1,
                timezone: "Europe/Athens",
                endsOn: null,
                endAfter: null,
                occurrenceStatus: "PENDING",
            },
            expectedRuleVersion: rule.version,
            editScope: "ALL",
            spread: row.expenseSpread,
            ...extra,
        }
    }
    const save = (value, index = 0) =>
        updateSeries(
            tx,
            value,
            rows[index].id,
            rows[index].version,
            "actor",
            "owner"
        )
    return { rows, rule, category, writes, input, save }
}

test("ALL adds relative spreads to pre-generated copies and the template without posting pending copies", async () => {
    const f = fixture()
    await f.save(
        f.input(0, { spread: { startMonth: "2025-11", monthCount: 12 } })
    )
    assert.deepEqual(f.writes.transactions[0].where.id.in, [
        "copy-2025",
        "copy-2026",
        "copy-2027",
    ])
    assert.equal(f.writes.transactions[0].data.status, undefined)
    assert.equal(f.writes.transactions[0].data.name, undefined)
    assert.deepEqual(f.writes.ledger, [])
    assert.deepEqual(
        f.writes.spreads,
        [2025, 2026, 2027].map((year) => ({
            transactionId: `copy-${year}`,
            startMonth: `${year}-11`,
            monthCount: 12,
        }))
    )
    const future = f.writes.audits.find(
        (audit) => audit.transactionId === "copy-2027"
    ).snapshot
    assert.equal(future.after.status, "PENDING")
    assert.equal(future.after.amount, "-39.99")
    assert.equal(future.after.notes, "Individual note")
    assert.equal(future.after.name, "Subscription")
    assert.deepEqual(future.changedFields, ["spread"])
    const template = f.writes.rules[0]
    assert.equal(template.spreadMonthCount, 12)
    assert.equal(template.spreadMonthOffset, 0)
    assert.equal(template.name, undefined)
    assert.equal(template.amount, undefined)
    assert.deepEqual(templateSpread({ ...f.rule, ...template }, "2028-11-28"), {
        startMonth: "2028-11",
        monthCount: 12,
    })
})

test("FUTURE excludes earlier occurrences and retains a relative spread offset", async () => {
    const f = fixture()
    await f.save(
        f.input(1, {
            editScope: "FUTURE",
            spread: { startMonth: "2026-12", monthCount: 12 },
        }),
        1
    )
    assert.deepEqual(f.writes.transactions[0].where.id.in, [
        "copy-2026",
        "copy-2027",
    ])
    assert.deepEqual(
        f.writes.spreads,
        [2026, 2027].map((year) => ({
            transactionId: `copy-${year}`,
            startMonth: `${year}-12`,
            monthCount: 12,
        }))
    )
    assert.equal(f.writes.rules[0].spreadMonthOffset, 1)
    assert.equal(f.writes.audits.length, 2)
})

test("reapplying a saved spread preserves the original's individual name and future pending status", async () => {
    const f = fixture()
    f.rows[0].expenseSpread = { startMonth: "2025-11", monthCount: 12 }
    await f.save(f.input(0, { applySpreadToSeries: true }))
    assert.equal(f.writes.transactions[0].data.name, undefined)
    assert.equal(f.writes.transactions[0].data.status, undefined)
    assert.equal(f.writes.spreads.length, 3)
    assert.equal(f.writes.rules[0].spreadMonthCount, 12)
})

test("a name-only edit leaves individual spreads and the template's spread unchanged", async () => {
    const f = fixture()
    f.rows[0].expenseSpread = { startMonth: "2025-11", monthCount: 12 }
    f.rows[2].expenseSpread = { startMonth: "2027-12", monthCount: 6 }
    f.rule.spreadMonthCount = 6
    await f.save(f.input(0, { name: "Changed name" }))
    assert.equal(f.writes.transactions[0].data.name, "Changed name")
    assert.equal(f.writes.transactions[0].data.status, undefined)
    assert.deepEqual(f.writes.spreadDeletes, [])
    assert.deepEqual(f.writes.spreads, [])
    assert.deepEqual(f.writes.ledger, [])
    assert.equal(f.writes.rules[0].spreadMonthCount, undefined)
    assert.deepEqual(f.writes.audits[2].snapshot.after.spread, {
        startMonth: "2027-12",
        monthCount: 6,
    })
})

test("removing spreading clears matching copies and the template without changing status", async () => {
    const f = fixture()
    f.rows[0].expenseSpread = { startMonth: "2025-11", monthCount: 12 }
    await f.save(f.input(0, { spread: null }))
    assert.equal(f.writes.spreadDeletes.length, 1)
    assert.deepEqual(f.writes.spreads, [])
    assert.equal(f.writes.rules[0].spreadMonthCount, null)
    assert.equal(f.writes.transactions[0].data.status, undefined)
})

test("amount and explicit status edits are independent of spreading and other individual fields", async () => {
    const f = fixture()
    await f.save(f.input(0, { amount: "45.00" }))
    assert.equal(f.writes.ledger[0].data.amount, "-45.00")
    assert.equal(f.writes.transactions[0].data.status, undefined)
    assert.deepEqual(f.writes.spreadDeletes, [])
    const status = fixture()
    await status.save(status.input(0, { status: "PENDING" }))
    assert.equal(status.writes.transactions[0].data.status, "PENDING")
    assert.deepEqual(status.writes.ledger, [])
})

test("stale series versions and invalid spread bounds fail before any writes", async () => {
    for (const invalid of ["version", "spread"]) {
        const f = fixture()
        if (invalid === "spread")
            f.rows[2].occurredAt = new Date("9999-12-28T00:00:00Z")
        const value = f.input(0, {
            spread: { startMonth: "2025-11", monthCount: 12 },
            ...(invalid === "version" ? { expectedRuleVersion: 1 } : {}),
        })
        await assert.rejects(() => f.save(value), RecurrenceError)
        assert.ok(
            Object.values(f.writes).every((writes) => writes.length === 0)
        )
    }
})

test("income conversion retains individual amounts and statuses while clearing expense spreads", async () => {
    const f = fixture()
    f.category.type = "INCOME"
    f.rows[0].expenseSpread = { startMonth: "2025-11", monthCount: 12 }
    await f.save(
        f.input(0, { type: "INCOME", categoryId: "income", spread: null })
    )
    assert.deepEqual(
        f.writes.ledger.map(({ data }) => data.amount),
        ["33.99", "39.99"]
    )
    assert.equal(f.writes.transactions[0].data.status, undefined)
    assert.equal(f.writes.spreadDeletes.length, 1)
    assert.deepEqual(f.writes.spreads, [])
    assert.equal(f.writes.rules[0].type, "INCOME")
    assert.equal(f.writes.rules[0].spreadMonthCount, null)
})

test("spreading a mixed expense/income selection fails before writes", async () => {
    const f = fixture()
    f.rows[2].type = "INCOME"
    await assert.rejects(
        () =>
            f.save(
                f.input(0, {
                    spread: { startMonth: "2025-11", monthCount: 12 },
                })
            ),
        /only be applied to expense/
    )
    assert.ok(Object.values(f.writes).every((writes) => writes.length === 0))
})
