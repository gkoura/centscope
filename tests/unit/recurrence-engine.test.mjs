import test from "node:test"
import assert from "node:assert/strict"
import { registerHooks } from "node:module"

const databaseModule = `data:text/javascript,${encodeURIComponent("export let client; export const setClient=value=>{client=value}; export const prisma={$transaction:async fn=>fn(client)};")}`

// Load the real service with an inert audit context and an in-memory transaction client.
// No database client, credentials, network, or application session is used.
registerHooks({
    resolve(specifier, context, next) {
        if (specifier === "server-only")
            return { url: "data:text/javascript,export {}", shortCircuit: true }
        if (specifier === "@/lib/prisma")
            return { url: databaseModule, shortCircuit: true }
        if (specifier === "@/lib/auth/session")
            return {
                url: "data:text/javascript,export const requireVerifiedSession=async()=>({user:{id:'actor'}})",
                shortCircuit: true,
            }
        if (specifier === "@/lib/recurring-deletion")
            return {
                url: "data:text/javascript,export const deleteRecurringSelection=()=>{}",
                shortCircuit: true,
            }
        if (specifier === "@/lib/transfers")
            return {
                url: "data:text/javascript,export const isTransferReference=()=>false;export const deleteOwnedTransfer=()=>{}",
                shortCircuit: true,
            }
        if (specifier === "@/lib/financial-access")
            return {
                url: "data:text/javascript,export const sharedAuditContext=()=>({});export const financialAccess=async()=>({ownerId:'owner'});export const lockFinancialAccess=async()=> 'owner';",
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
    updateRuleSchedule,
    ruleInput,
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
        nextIndex: 3,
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
    rule.allocations = [{ accountWalletId: "bank", amount: rule.amount }]
    const wallet = {
        id: "bank",
        walletId: "bank-wallet",
        financialAccount: { ownerId: "owner", name: "Fixture account" },
        wallet: {
            ownerId: "owner",
            name: "Bank",
            currency: "EUR",
            archivedAt: null,
        },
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
        idempotencyKey: index
            ? `recurring:series:${year}-11-28`
            : "manual-request",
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
        ruleCreates: [],
        deletes: [],
        dateUpdates: [],
        slotDeletes: [],
        slots: [],
    }
    const exclusions = []
    let selectedId = rows[0].id
    const tx = {
        transaction: {
            findFirst: async () => {
                const row = rows.find((row) => row.id === selectedId)
                return row
                    ? {
                          ...row,
                          occurrence: { ...row.occurrence, rule: { ...rule } },
                      }
                    : null
            },
            findMany: async ({ where }) =>
                where.status
                    ? rows.filter(
                          (row) =>
                              row.status === where.status &&
                              row.occurrence.scheduledFor >
                                  where.occurrence.scheduledFor.gt
                      )
                    : rows.filter(
                          (row) =>
                              !where.occurrence.scheduledFor ||
                              row.occurrence.scheduledFor >=
                                  where.occurrence.scheduledFor.gte
                      ),
            updateMany: async (args) => writes.transactions.push(args),
            deleteMany: async (args) => writes.deletes.push(args),
        },
        $queryRaw: async () => [],
        $executeRaw: async (strings, ...parameters) => {
            const query = Prisma.sql(strings, ...parameters)
            writes.dateUpdates.push(query.values)
            for (let i = 0; i < query.values.length; i += 3) {
                const row = rows.find((row) => row.id === query.values[i])
                row.occurredAt = query.values[i + 1]
                row.idempotencyKey = query.values[i + 2]
            }
        },
        accountWallet: {
            findFirst: async () => wallet,
            findMany: async ({ where }) =>
                where.id.in.map((id) => ({ ...wallet, id, walletId: id })),
        },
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
        recurrenceOccurrence: {
            findFirst: async ({ where, orderBy }) =>
                [...rows.map((row) => row.occurrence), ...exclusions]
                    .filter((slot) => slot.ruleId === where.ruleId)
                    .sort((a, b) => b.scheduledFor - a.scheduledFor)[0],
            findMany: async ({ where }) =>
                [
                    ...rows.map((row) => ({
                        id: `slot-${row.id}`,
                        ruleId: rule.id,
                        transactionId: row.id,
                        scheduledFor: row.occurrence.scheduledFor,
                        skippedAt: null,
                        createdAt: new Date(),
                    })),
                    ...exclusions,
                ].filter(
                    (slot) =>
                        slot.ruleId === where.ruleId &&
                        (!where.scheduledFor ||
                            slot.scheduledFor >= where.scheduledFor.gte)
                ),
            deleteMany: async (args) => writes.slotDeletes.push(args),
            createMany: async ({ data }) => {
                writes.slots.push(...data)
                for (const slot of data) {
                    const row = rows.find(
                        (row) => row.id === slot.transactionId
                    )
                    if (row)
                        Object.assign(row.occurrence, {
                            scheduledFor: slot.scheduledFor,
                            ruleId: slot.ruleId,
                        })
                    else
                        Object.assign(
                            exclusions.find((e) => e.id === slot.id),
                            slot
                        )
                }
            },
        },
        recurrenceRule: {
            create: async ({ data }) => {
                writes.ruleCreates.push(data)
                return data
            },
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
    return { rows, rule, category, wallet, tx, writes, input, save, exclusions }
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

function endingFixture(type = "EXPENSE") {
    const date = (value) => new Date(`${value}T00:00:00Z`)
    const wallet = (id) => ({
        id,
        walletId: id,
        archivedAt: null,
        financialAccount: {
            ownerId: "owner",
            name: "Fixture account",
            archivedAt: null,
        },
        wallet: {
            ownerId: "owner",
            name: id,
            currency: "EUR",
            archivedAt: null,
        },
    })
    const rule = {
        id: "ending-series",
        version: 1,
        createdById: "actor",
        type,
        name: "Template",
        notes: null,
        amount: new Prisma.Decimal("12.34"),
        sourceId: "bank",
        source: { ...wallet("bank"), financialAccountId: "account" },
        destinationId: type === "TRANSFER" ? "cash" : null,
        destination:
            type === "TRANSFER"
                ? { ...wallet("cash"), financialAccountId: "account" }
                : null,
        destinationAmount: new Prisma.Decimal("12.34"),
        categoryId: type === "TRANSFER" ? null : "category",
        category:
            type === "TRANSFER"
                ? null
                : {
                      id: "category",
                      type,
                      financialAccountId: "account",
                      archivedAt: null,
                      parent: null,
                  },
        frequency: "MONTHLY",
        interval: 1,
        timezone: "UTC",
        startsAt: date("2026-01-31"),
        endsAt: date("2026-08-31"),
        endAfter: null,
        nextIndex: 8,
        nextOccurrenceAt: null,
        stoppedAt: null,
        pausedAt: null,
        spreadMonthCount: null,
        spreadMonthOffset: 0,
    }
    rule.allocations =
        type === "TRANSFER"
            ? []
            : [
                  {
                      accountWalletId: "bank",
                      amount: rule.amount,
                      accountWallet: {
                          ...wallet("bank"),
                          financialAccountId: "account",
                      },
                  },
              ]
    const rows = new Map(),
        slots = new Map(),
        audits = [],
        writes = []
    const entries = (transactionId, amount) => [
        {
            id: transactionId + "-entry",
            transactionId,
            financialAccountId: "account",
            accountWalletId: "bank",
            accountWallet: wallet("bank"),
            categoryId: rule.categoryId,
            amount: new Prisma.Decimal(
                type === "INCOME" ? amount : `-${amount}`
            ),
        },
        ...(type === "TRANSFER"
            ? [
                  {
                      id: transactionId + "-destination",
                      transactionId,
                      financialAccountId: "account",
                      accountWalletId: "cash",
                      accountWallet: wallet("cash"),
                      categoryId: null,
                      amount: new Prisma.Decimal(amount),
                  },
              ]
            : []),
    ]
    for (const [index, day] of [
        "2026-01-31",
        "2026-02-28",
        "2026-03-31",
        "2026-04-30",
        "2026-05-31",
        "2026-06-30",
    ].entries()) {
        const id = "saved-" + index
        const occurrence = {
            id: "slot-" + index,
            ruleId: rule.id,
            scheduledFor: date(day),
            transactionId: id,
            skippedAt: null,
        }
        slots.set(day, occurrence)
        rows.set(id, {
            id,
            createdById: "actor",
            idempotencyKey: `recurring:${rule.id}:${day}`,
            name: "Individual name " + index,
            type,
            notes: "Keep this note",
            status: [0, 2, 5].includes(index) ? "POSTED" : "PENDING",
            occurredAt: date(index === 4 ? "2026-03-01" : day),
            version: 2,
            expenseSpread: null,
            occurrence,
            entries: entries(id, "15.67"),
        })
    }
    for (const day of ["2026-07-31", "2026-08-31"])
        slots.set(day, {
            id: "excluded-" + day,
            ruleId: rule.id,
            scheduledFor: date(day),
            transactionId: null,
            skippedAt: date("2026-01-01"),
        })
    const tx = {
        transaction: {
            findMany: async ({ where }) =>
                [...rows.values()].filter(
                    (row) =>
                        row.status === where.status &&
                        row.occurrence.scheduledFor >
                            where.occurrence.scheduledFor.gt
                ),
            createMany: async ({ data }) => {
                for (const row of data) {
                    assert.ok(
                        ![...rows.values()].some(
                            (old) => old.idempotencyKey === row.idempotencyKey
                        )
                    )
                    rows.set(row.id, {
                        ...row,
                        version: 1,
                        expenseSpread: null,
                        entries: [],
                    })
                }
            },
            deleteMany: async ({ where }) => {
                writes.push({ deleted: where.id.in })
                for (const id of where.id.in) {
                    assert.equal(rows.get(id).status, "PENDING")
                    rows.delete(id)
                    for (const audit of audits)
                        if (audit.liveTransactionId === id)
                            audit.liveTransactionId = null
                }
            },
        },
        ledgerEntry: {
            createMany: async ({ data }) => {
                for (const entry of data)
                    rows.get(entry.transactionId).entries.push({
                        ...entry,
                        amount: new Prisma.Decimal(entry.amount),
                        accountWallet: wallet(entry.accountWalletId),
                    })
            },
        },
        expenseSpread: { createMany: async () => {} },
        transactionChange: {
            createMany: async ({ data }) =>
                audits.push(...structuredClone(data)),
        },
        recurrenceOccurrence: {
            findFirst: async ({ orderBy }) =>
                [...slots.values()].sort((a, b) =>
                    orderBy.scheduledFor === "asc"
                        ? a.scheduledFor - b.scheduledFor
                        : b.scheduledFor - a.scheduledFor
                )[0] ?? null,
            findMany: async ({ where }) =>
                [...slots.values()].filter((slot) =>
                    where.scheduledFor.in.some(
                        (date) => date.getTime() === slot.scheduledFor.getTime()
                    )
                ),
            createMany: async ({ data }) => {
                for (const slot of data) {
                    const day = slot.scheduledFor.toISOString().slice(0, 10)
                    assert.ok(!slots.has(day))
                    slots.set(day, slot)
                    rows.get(slot.transactionId).occurrence = slot
                }
            },
            deleteMany: async ({ where }) => {
                for (const [day, slot] of slots)
                    if (where.transactionId.in.includes(slot.transactionId))
                        slots.delete(day)
            },
        },
        recurrenceRule: {
            findFirst: async () => rule,
            update: async ({ data }) => {
                writes.push({ rule: data })
                const version = rule.version
                Object.assign(rule, data)
                rule.version = version + (data.version?.increment ?? 0)
                return rule
            },
        },
    }
    tx.$queryRaw = async () => []
    tx.transaction.findFirst = async ({ where }) => {
        const row = rows.get(where.id)
        return row &&
            row.entries.some(
                (entry) =>
                    entry.financialAccountId ===
                    where.entries.some.financialAccountId
            )
            ? { ...row, occurrence: { ...row.occurrence, rule: { ...rule } } }
            : null
    }
    tx.transaction.update = async ({ where, data }) => {
        const row = rows.get(where.id),
            version = row.version
        Object.assign(row, data)
        row.version = version + data.version.increment
    }
    tx.accountWallet = {
        findFirst: async ({ where }) => wallet(where.id),
        findMany: async ({ where }) => where.id.in.map((id) => wallet(id)),
    }
    tx.category = { findFirst: async () => rule.category }
    tx.ledgerEntry.update = async ({ where, data }) => {
        for (const row of rows.values()) {
            const entry = row.entries.find((entry) => entry.id === where.id)
            if (entry) Object.assign(entry, data)
        }
    }
    tx.expenseSpread.deleteMany = async () => {}
    tx.recurrenceOccurrence.findUnique = async ({ where }) =>
        [...slots.values()].find(
            (slot) => slot.transactionId === where.transactionId
        )
    tx.transactionChange.create = async ({ data }) => {
        assert.ok(
            rows.has(data.liveTransactionId),
            "Audit live reference must exist"
        )
        audits.push(structuredClone(data))
    }
    const createAudits = tx.transactionChange.createMany
    tx.transactionChange.createMany = async (args) => {
        for (const row of args.data)
            assert.ok(
                rows.has(row.liveTransactionId),
                "Audit live reference must exist"
            )
        return createAudits(args)
    }
    const save = async (ending, selected = "saved-5") =>
        updateRuleSchedule(
            tx,
            structuredCloneRule(),
            { ...ruleInput(rule), ...ending },
            {
                accountId: "account",
                ownerId: "owner",
                userId: "actor",
                transactionId: selected,
            }
        )
    const structuredCloneRule = () => ({ ...rule })
    return { rule, rows, slots, audits, writes, save, tx }
}

test("shortening the ending retires only Pending slots, preserves first/Posted payments and records exact deletion audits", async () => {
    for (const type of ["EXPENSE", "INCOME", "TRANSFER"]) {
        const f = endingFixture(type)
        const original = JSON.stringify(f.rows.get("saved-0"))
        const posted = JSON.stringify(f.rows.get("saved-5"))
        await f.save({ endsOn: "2026-03-31" })
        assert.deepEqual(
            [...f.rows.keys()],
            ["saved-0", "saved-1", "saved-2", "saved-5"]
        )
        assert.equal(JSON.stringify(f.rows.get("saved-0")), original)
        assert.equal(JSON.stringify(f.rows.get("saved-5")), posted)
        assert.equal(f.rule.startsAt.toISOString().slice(0, 10), "2026-01-31")
        assert.equal(f.rule.endsAt.toISOString().slice(0, 10), "2026-03-31")
        assert.equal(f.rule.nextOccurrenceAt, null)
        assert.ok(f.slots.has("2026-07-31") && f.slots.has("2026-08-31"))
        assert.ok(!f.slots.has("2026-04-30") && !f.slots.has("2026-05-31"))
        const deleted = f.audits.filter((a) => a.action === "DELETED")
        assert.equal(deleted.length, 2)
        assert.ok(
            deleted.every(
                (a) =>
                    a.snapshot.status === "PENDING" &&
                    a.snapshot.reason === "REPEAT_END_CHANGED" &&
                    a.liveTransactionId === null
            )
        )
        assert.equal(
            deleted[0].snapshot.entries[0].amount,
            type === "INCOME" ? "15.67" : "-15.67"
        )
    }
})

test("extending restores retired slots before later Posted payments while manual deletions/skips stay excluded", async () => {
    const f = endingFixture()
    await f.save({ endsOn: "2026-03-31" })
    await f.save({ endsOn: "2026-09-30" })
    assert.equal(f.rows.size, 7)
    for (const day of ["2026-04-30", "2026-05-31", "2026-09-30"]) {
        const row = f.rows.get(f.slots.get(day).transactionId)
        assert.equal(row.status, "PENDING")
        assert.equal(row.entries[0].amount.toFixed(2), "-12.34")
        assert.equal(row.occurredAt.toISOString().slice(0, 10), day)
    }
    assert.equal(f.slots.get("2026-06-30").transactionId, "saved-5")
    assert.equal(f.slots.get("2026-07-31").transactionId, null)
    assert.equal(f.slots.get("2026-08-31").transactionId, null)
    const ids = [...f.rows.keys()]
    await f.save({ endsOn: "2026-09-30" })
    assert.deepEqual([...f.rows.keys()], ids)
})

test("count endings are measured from the original start, even when editing a later occurrence", async () => {
    const f = endingFixture()
    await f.save({ endsOn: null, endAfter: 2 })
    assert.equal(f.rule.endAfter, 2)
    assert.ok(f.rows.has("saved-0") && f.rows.has("saved-1"))
    assert.ok(f.rows.has("saved-2") && f.rows.has("saved-5"))
    assert.ok(!f.rows.has("saved-3") && !f.rows.has("saved-4"))
})

test("invalid endings fail before writes and paused/stopped schedules remain paused/stopped", async () => {
    for (const ending of [
        { endsOn: "2026-01-30" },
        { endAfter: 10001, endsOn: null },
        { endsOn: "2026-02-30" },
    ]) {
        const f = endingFixture()
        await assert.rejects(() => f.save(ending), RecurrenceError)
        assert.equal(f.writes.length, 0)
        assert.equal(f.audits.length, 0)
    }
    for (const state of ["pausedAt", "stoppedAt"]) {
        const f = endingFixture()
        f.rule[state] = new Date()
        await f.save({ endsOn: "2026-09-30" })
        assert.equal(f.rows.size, 6)
        assert.ok(f.rule[state])
        if (state === "stoppedAt") assert.equal(f.rule.nextOccurrenceAt, null)
    }
})

test("a future continuation ending must include its selected occurrence before writes", async () => {
    const f = fixture()
    const input = f.input(1, {
        repeat: { ...f.input(1).repeat, endsOn: "2025-12-31" },
        editScope: "FUTURE",
    })
    await assert.rejects(
        () => f.save(input, 1),
        /include the selected occurrence/
    )
    assert.ok(Object.values(f.writes).every((w) => w.length === 0))
})

const { updateOwnedTransaction } = await import("../../src/lib/transactions.ts")
const database = await import(databaseModule)
function occurrenceInput(f, id, ending) {
    const row = f.rows.get(id)
    return {
        financialAccountId: "account",
        requestId: "unused",
        accountWalletId: "bank",
        categoryId: "category",
        type: row.type,
        name: row.name,
        notes: row.notes,
        date: row.occurredAt.toISOString().slice(0, 10),
        status: row.status,
        amount: row.entries[0].amount.abs().toFixed(2),
        editScope: "ONLY",
        expectedRuleVersion: f.rule.version,
        repeatEnding: ending,
    }
}

test("saving Only this occurrence persists the ending from the first or later transaction without changing the template", async () => {
    for (const id of ["saved-0", "saved-5", "saved-4"]) {
        const f = endingFixture()
        database.setClient(f.tx)
        const input = occurrenceInput(f, id, {
            endsOn: "2026-03-31",
            endAfter: null,
        })
        input.name = "Only this name changes"
        await updateOwnedTransaction(input, id, 2)
        assert.equal(f.rule.endsAt.toISOString().slice(0, 10), "2026-03-31")
        assert.equal(f.rule.name, "Template")
        assert.equal(f.rows.has("saved-3"), false)
        assert.equal(f.rows.has("saved-4"), false)
        assert.equal(f.rows.get("saved-5").status, "POSTED")
        assert.ok(
            f.audits.some(
                (a) => a.action === "UPDATED" && a.transactionId === id
            )
        )
        assert.ok(
            f.audits.some(
                (a) => a.action === "REPEAT_UPDATED" && a.transactionId === id
            )
        )
    }
})

test("individual ending saves reject stale rules, unavailable accounts and invalid original-start boundaries before transaction writes", async () => {
    for (const invalid of ["version", "account", "ending"]) {
        const f = endingFixture()
        database.setClient(f.tx)
        const input = occurrenceInput(f, "saved-5", {
            endsOn: "2026-03-31",
            endAfter: null,
        })
        if (invalid === "version") input.expectedRuleVersion = 0
        if (invalid === "account") input.financialAccountId = "other"
        if (invalid === "ending") input.repeatEnding.endsOn = "2026-01-30"
        const before = JSON.stringify([...f.rows])
        await assert.rejects(() => updateOwnedTransaction(input, "saved-5", 2))
        assert.equal(JSON.stringify([...f.rows]), before)
        assert.equal(f.writes.length, 0)
        assert.equal(f.audits.length, 0)
    }
})

function splitFixture() {
    const f = fixture()
    for (const [index, row] of f.rows.entries()) {
        row.entries[0].amount = new Prisma.Decimal(index === 2 ? "-25" : "-20")
        row.entries.push({
            ...row.entries[0],
            accountWalletId: "cash",
            amount: new Prisma.Decimal(index === 2 ? "-14.99" : "-13.99"),
            accountWallet: { ...f.wallet, id: "cash", walletId: "cash" },
        })
    }
    f.tx.ledgerEntry.deleteMany = async (args) =>
        f.writes.ledger.push({ delete: args })
    f.tx.ledgerEntry.createMany = async (args) =>
        f.writes.ledger.push({ create: args })
    return f
}
test("split series name edits preserve occurrence breakdown overrides", async () => {
    const f = splitFixture()
    await f.save(
        f.input(0, {
            name: "Renamed",
            amount: "33.99",
            allocations: [
                { accountWalletId: "bank", amount: "20" },
                { accountWalletId: "cash", amount: "13.99" },
            ],
        })
    )
    assert.deepEqual(f.writes.ledger, [])
    assert.equal(f.writes.rules[0].allocations, undefined)
    assert.equal(f.writes.audits[2].snapshot.after.amount, "-39.99")
    assert.deepEqual(
        f.writes.audits[2].snapshot.after.allocations.map((e) => e.amount),
        ["25.00", "14.99"]
    )
    assert.equal(f.writes.transactions[0].data.status, undefined)
})
test("changing a split replaces its complete allocation field across FUTURE and updates the template", async () => {
    const f = splitFixture()
    const allocations = [
        { accountWalletId: "bank", amount: "30.00" },
        { accountWalletId: "cash", amount: "3.99" },
    ]
    await f.save(
        f.input(1, { editScope: "FUTURE", amount: "33.99", allocations }),
        1
    )
    const entries = f.writes.ledger.find((e) => e.create).create.data
    assert.equal(entries.length, 4)
    assert.ok(entries.every((e) => e.transactionId !== f.rows[0].id))
    assert.deepEqual(
        entries.map((e) => e.amount.toFixed(2)),
        ["-30.00", "-3.99", "-30.00", "-3.99"]
    )
    assert.equal(f.writes.rules[0].amount, "33.99")
    assert.deepEqual(f.writes.rules[0].allocations.create, allocations)
    assert.equal(f.writes.transactions[0].data.status, undefined)
})
test("recurrence generation prepares one Pending transaction containing every template allocation", async () => {
    const f = endingFixture("INCOME")
    f.rule.allocations = [
        { ...f.rule.allocations[0], amount: new Prisma.Decimal("10") },
        {
            accountWalletId: "cash",
            amount: new Prisma.Decimal("2.34"),
            accountWallet: { ...f.rule.source, id: "cash", walletId: "cash" },
        },
    ]
    await f.save({ endsOn: "2026-03-31", endAfter: null })
    await f.save({ endsOn: "2026-08-31", endAfter: null })
    const generated = [...f.rows.values()].filter(
        (row) => row.id.startsWith("saved-") === false
    )
    assert.equal(generated.length, 2)
    for (const row of generated) {
        assert.equal(row.status, "PENDING")
        assert.deepEqual(
            row.entries.map((e) => e.amount.toFixed(2)),
            ["10.00", "2.34"]
        )
    }
})

test("an unavailable extra template wallet pauses recurrence without generating partial payments", async () => {
    const f = endingFixture("INCOME")
    f.rule.allocations = [
        { ...f.rule.allocations[0], amount: new Prisma.Decimal("10") },
        {
            accountWalletId: "cash",
            amount: new Prisma.Decimal("2.34"),
            accountWallet: {
                ...f.rule.source,
                id: "cash",
                archivedAt: new Date(),
            },
        },
    ]
    await f.save({ endsOn: "2026-03-31", endAfter: null })
    const before = f.rows.size
    await f.save({ endsOn: "2026-08-31", endAfter: null })
    assert.equal(f.rows.size, before)
    assert.ok(f.rule.pausedAt)
})

test("ALL date edits rebase existing payments, exclusions and future generation without posting", async () => {
    const f = fixture()
    f.exclusions.push({
        id: "skipped",
        ruleId: f.rule.id,
        transactionId: null,
        scheduledFor: new Date("2028-11-28T00:00:00Z"),
        skippedAt: new Date(),
        createdAt: new Date(),
    })
    await f.save(f.input(1, { date: "2026-12-05" }), 1)
    assert.deepEqual(
        f.writes.audits.map((a) => a.snapshot.after.date),
        ["2025-12-05", "2026-12-05", "2027-12-05"]
    )
    assert.deepEqual(
        f.writes.audits.map((a) => a.snapshot.after.status),
        ["POSTED", "POSTED", "PENDING"]
    )
    assert.equal(
        f.writes.rules[0].startsAt.toISOString().slice(0, 10),
        "2025-12-05"
    )
    assert.equal(
        f.writes.rules[0].nextOccurrenceAt.toISOString().slice(0, 10),
        "2029-12-05"
    )
    assert.equal(
        f.writes.slots.at(-1).scheduledFor.toISOString().slice(0, 10),
        "2028-12-05"
    )
    assert.ok(f.writes.slots.at(-1).skippedAt)
    assert.equal(f.writes.slots.at(-1).transactionId, null)
    assert.equal(f.rows[0].idempotencyKey, "manual-request")
    assert.equal(
        f.rows[1].idempotencyKey,
        "recurring:series:rescheduled:copy-2026"
    )
    assert.deepEqual(f.writes.audits[0].snapshot.changedFields, ["date"])
    assert.deepEqual(f.writes.ledger, [])
    assert.deepEqual(f.writes.spreads, [])
})

test("a backwards date move preserves individual date overrides and spread settings", async () => {
    const f = fixture()
    f.rows[2].occurredAt = new Date("2027-11-30T00:00:00Z")
    f.rows[2].expenseSpread = { startMonth: "2027-12", monthCount: 6 }
    await f.save(f.input(0, { date: "2024-10-25" }))
    assert.deepEqual(
        f.writes.audits.map((a) => a.snapshot.after.date),
        ["2024-10-25", "2025-10-25", "2026-10-27"]
    )
    assert.deepEqual(f.writes.audits[2].snapshot.after.spread, {
        startMonth: "2027-12",
        monthCount: 6,
    })
    assert.equal(
        f.writes.rules[0].nextOccurrenceAt.toISOString().slice(0, 10),
        "2027-10-25"
    )
    assert.equal(f.writes.spreadDeletes.length, 0)
})

test("invalid schedule bounds fail before writes", async () => {
    for (const extra of [{ date: "9999-12-31" }]) {
        const f = fixture()
        await assert.rejects(() => f.save(f.input(0, extra)), RecurrenceError)
        assert.ok(Object.values(f.writes).every((w) => w.length === 0))
    }
})

test("FUTURE date edits move only the tail, preserve exclusions and retire earlier generation", async () => {
    const f = fixture()
    f.exclusions.push({
        id: "skip",
        ruleId: f.rule.id,
        transactionId: null,
        scheduledFor: new Date("2028-11-28T00:00:00Z"),
        skippedAt: new Date(),
        createdAt: new Date(),
    })
    const prior = JSON.stringify(f.rows[0])
    await f.save(f.input(1, { editScope: "FUTURE", date: "2026-12-05" }), 1)
    assert.equal(JSON.stringify(f.rows[0]), prior)
    assert.deepEqual(
        f.writes.audits.map((a) => a.snapshot.after.date),
        ["2026-12-05", "2027-12-05"]
    )
    assert.deepEqual(
        f.writes.audits.map((a) => a.snapshot.after.status),
        ["POSTED", "PENDING"]
    )
    const continuation = f.writes.ruleCreates[0]
    assert.notEqual(continuation.id, f.rule.id)
    assert.equal(continuation.name, f.rule.name)
    assert.equal(continuation.startsAt.toISOString().slice(0, 10), "2026-12-05")
    assert.ok(f.writes.rules[0].stoppedAt)
    assert.equal(f.writes.rules[0].nextOccurrenceAt, null)
    assert.equal(
        f.writes.rules[1].nextOccurrenceAt.toISOString().slice(0, 10),
        "2029-12-05"
    )
    assert.ok(f.writes.slots.every((s) => s.ruleId === continuation.id))
    assert.equal(f.writes.slots.at(-1).transactionId, null)
    assert.ok(f.writes.slots.at(-1).skippedAt)
    assert.equal(
        f.writes.slots.at(-1).scheduledFor.toISOString().slice(0, 10),
        "2028-12-05"
    )
    assert.equal(f.writes.audits[0].snapshot.previousRuleId, f.rule.id)
    assert.deepEqual(f.writes.ledger, [])
})

test("FUTURE cadence edits reschedule existing tail and allow backwards dates without changing history", async () => {
    for (const date of ["2026-11-28", "2024-12-31"]) {
        const f = fixture()
        const prior = JSON.stringify(f.rows[0])
        const settings = {
            ...ruleInput(f.rule),
            frequency: "MONTHLY",
            interval: 2,
            endAfter: 3,
        }
        await f.save(
            f.input(1, { editScope: "FUTURE", date, repeat: settings }),
            1
        )
        assert.equal(JSON.stringify(f.rows[0]), prior)
        assert.equal(f.writes.audits[0].snapshot.after.date, date)
        assert.equal(f.writes.rules[1].frequency, "MONTHLY")
        assert.equal(f.writes.rules[1].interval, 2)
        assert.equal(f.writes.rules[1].endAfter, 3)
        assert.equal(f.writes.rules[1].nextIndex, 2)
        assert.equal(
            f.writes.audits[1].snapshot.after.date,
            date === "2026-11-28" ? "2027-01-28" : "2025-02-28"
        )
    }
})

test("FUTURE ending-only changes preserve earlier rule settings and payment dates", async () => {
    const f = fixture()
    const prior = JSON.stringify(f.rows[0])
    await f.save(
        f.input(1, {
            editScope: "FUTURE",
            repeat: { ...ruleInput(f.rule), endAfter: 2 },
        }),
        1
    )
    assert.equal(JSON.stringify(f.rows[0]), prior)
    assert.equal(f.rule.endAfter, null)
    assert.equal(f.writes.rules[0].endAfter, undefined)
    assert.equal(f.writes.rules[1].endAfter, 3) // one preceding slot plus two remaining
    assert.equal(f.writes.rules[1].nextOccurrenceAt, null)
    assert.deepEqual(
        f.writes.audits
            .filter((a) => a.action === "UPDATED")
            .map((a) => a.snapshot.after.date),
        ["2026-11-28", "2027-11-28"]
    )
})

test("FUTURE unchanged remaining count does not split or shorten the schedule", async () => {
    const f = fixture()
    f.rule.endAfter = 5
    await f.save(
        f.input(1, {
            editScope: "FUTURE",
            name: "New name",
            repeat: { ...ruleInput(f.rule), endAfter: 4 },
        }),
        1
    )
    assert.equal(f.writes.ruleCreates.length, 0)
    assert.equal(f.writes.rules[0].endAfter, 5)
    assert.equal(f.writes.rules[0].stoppedAt, undefined)
})

test("ALL cadence-only changes rebase existing instances as well as future generation", async () => {
    const f = fixture()
    await f.save(
        f.input(0, { repeat: { ...ruleInput(f.rule), frequency: "MONTHLY" } })
    )
    assert.deepEqual(
        f.writes.audits.map((a) => a.snapshot.after.date),
        ["2025-11-28", "2025-12-28", "2026-01-28"]
    )
    assert.equal(
        f.writes.rules[0].nextOccurrenceAt.toISOString().slice(0, 10),
        "2026-02-28"
    )
})

test("future date, split allocations and spreads can be changed together", async () => {
    const f = splitFixture()
    const allocations = [
        { accountWalletId: "bank", amount: "30.00" },
        { accountWalletId: "cash", amount: "3.99" },
    ]
    await f.save(
        f.input(1, {
            editScope: "FUTURE",
            date: "2026-12-05",
            amount: "33.99",
            allocations,
            spread: { startMonth: "2026-12", monthCount: 12 },
        }),
        1
    )
    assert.deepEqual(
        f.writes.spreads.map((s) => s.startMonth),
        ["2026-12", "2027-12"]
    )
    assert.equal(f.writes.ledger.find((e) => e.create).create.data.length, 4)
    assert.deepEqual(f.writes.rules[1].allocations.create, allocations)
    assert.deepEqual(
        f.writes.audits.map((a) => a.snapshot.after.date),
        ["2026-12-05", "2027-12-05"]
    )
})

test("paused and stopped states survive future continuations and stale forms never write", async () => {
    for (const state of ["pausedAt", "stoppedAt"]) {
        const f = fixture()
        f.rule[state] = new Date("2026-01-01T00:00:00Z")
        await f.save(f.input(1, { editScope: "FUTURE", date: "2026-12-05" }), 1)
        assert.equal(f.writes.ruleCreates[0][state], f.rule[state])
        if (state === "stoppedAt")
            assert.equal(f.writes.rules[1].nextOccurrenceAt, null)
    }
    const f = fixture()
    await assert.rejects(
        () =>
            f.save(
                f.input(1, {
                    editScope: "FUTURE",
                    date: "2026-12-05",
                    expectedRuleVersion: 0,
                }),
                1
            ),
        RecurrenceError
    )
    assert.ok(Object.values(f.writes).every((w) => w.length === 0))
})

test("legacy mixed-cadence slots can be normalized by a future schedule edit", async () => {
    const f = fixture()
    f.rows[2].occurrence.scheduledFor = new Date("2027-01-15T00:00:00Z")
    f.rows[2].occurredAt = new Date("2027-01-15T00:00:00Z")
    await f.save(
        f.input(1, {
            editScope: "FUTURE",
            date: "2026-12-05",
            repeat: { ...ruleInput(f.rule), frequency: "MONTHLY" },
        }),
        1
    )
    assert.deepEqual(
        f.writes.audits.map((a) => a.snapshot.after.date),
        ["2026-12-05", "2027-01-05"]
    )
})

// Exercise the real split and generator together, enforcing slot/key uniqueness.
function liveSeriesFixture() {
    const f = fixture()
    const rules = new Map([[f.rule.id, { ...f.rule }]])
    const slots = new Map(
        f.rows.map((row) => [
            row.occurrence.scheduledFor.toISOString().slice(0, 10),
            {
                id: `slot-${row.id}`,
                ruleId: f.rule.id,
                transactionId: row.id,
                scheduledFor: row.occurrence.scheduledFor,
                skippedAt: null,
                createdAt: new Date(),
            },
        ])
    )
    const values = () => [...slots.values()]
    const matches = (slot, where) =>
        slot.ruleId === where.ruleId &&
        (!where.scheduledFor?.gte ||
            slot.scheduledFor >= where.scheduledFor.gte) &&
        (!where.scheduledFor?.in ||
            where.scheduledFor.in.some((d) => +d === +slot.scheduledFor)) &&
        (!where.transactionId?.in ||
            where.transactionId.in.includes(slot.transactionId))
    f.tx.recurrenceOccurrence = {
        findMany: async ({ where }) =>
            values()
                .filter((s) => matches(s, where))
                .map((s) => ({ ...s })),
        findFirst: async ({ where, orderBy }) =>
            values()
                .filter((s) => matches(s, where))
                .sort((a, b) =>
                    orderBy.scheduledFor === "asc"
                        ? a.scheduledFor - b.scheduledFor
                        : b.scheduledFor - a.scheduledFor
                )[0] ?? null,
        deleteMany: async ({ where }) => {
            for (const [key, slot] of slots)
                if (matches(slot, where)) slots.delete(key)
        },
        createMany: async ({ data }) => {
            for (const slot of data) {
                assert.ok(
                    !values().some(
                        (s) =>
                            s.ruleId === slot.ruleId &&
                            +s.scheduledFor === +slot.scheduledFor
                    )
                )
                slots.set(
                    slot.id ??
                        `${slot.ruleId}:${slot.scheduledFor.toISOString()}`,
                    { ...slot }
                )
                const row = f.rows.find((r) => r.id === slot.transactionId)
                if (row) row.occurrence = { ...slot }
            }
        },
    }
    f.tx.recurrenceRule = {
        create: async ({ data }) => {
            const result = {
                ...data,
                version: 1,
                allocations: data.allocations.create,
            }
            rules.set(data.id, result)
            return result
        },
        update: async ({ where, data }) => {
            const rule = rules.get(where.id)
            for (const [key, value] of Object.entries(data)) {
                if (value === undefined) continue
                if (key === "version") rule.version += value.increment
                else if (key === "allocations") rule.allocations = value.create
                else rule[key] = value
            }
            return { ...rule }
        },
        findFirst: async ({ where }) => {
            const rule = rules.get(where.id)
            return {
                ...rule,
                source: { ...f.wallet, financialAccountId: "account" },
                category: { ...f.category, financialAccountId: "account" },
                allocations: rule.allocations.map((a) => ({
                    ...a,
                    amount: new Prisma.Decimal(a.amount),
                    accountWallet: {
                        ...f.wallet,
                        financialAccountId: "account",
                    },
                })),
            }
        },
    }
    f.tx.transaction.findMany = async ({ where }) =>
        f.rows
            .filter(
                (row) =>
                    row.occurrence?.ruleId === where.occurrence.ruleId &&
                    (!where.status || row.status === where.status) &&
                    (!where.occurrence.scheduledFor?.gte ||
                        row.occurrence.scheduledFor >=
                            where.occurrence.scheduledFor.gte) &&
                    (!where.occurrence.scheduledFor?.gt ||
                        row.occurrence.scheduledFor >
                            where.occurrence.scheduledFor.gt)
            )
            .map((row) => ({ ...row, occurrence: { ...row.occurrence } }))
    f.tx.transaction.updateMany = async ({ where, data }) => {
        for (const row of f.rows.filter((row) =>
            where.id.in.includes(row.id)
        )) {
            for (const [key, value] of Object.entries(data))
                if (value !== undefined)
                    row[key] =
                        key === "version"
                            ? row.version + value.increment
                            : value
        }
    }
    f.tx.transaction.deleteMany = async ({ where }) => {
        for (let i = f.rows.length - 1; i >= 0; i--)
            if (where.id.in.includes(f.rows[i].id)) f.rows.splice(i, 1)
    }
    f.tx.transaction.createMany = async ({ data }) => {
        for (const row of data) {
            assert.ok(
                !f.rows.some((r) => r.idempotencyKey === row.idempotencyKey)
            )
            f.rows.push({
                ...row,
                version: 1,
                expenseSpread: null,
                entries: [],
            })
        }
    }
    f.tx.ledgerEntry.createMany = async ({ data }) => {
        for (const entry of data)
            f.rows
                .find((r) => r.id === entry.transactionId)
                .entries.push({
                    ...entry,
                    amount: new Prisma.Decimal(entry.amount),
                    accountWallet: f.wallet,
                })
    }
    return { ...f, rules, slots }
}

test("future split generates the remaining new cadence once, retaining a skipped slot and prior payments", async () => {
    const f = liveSeriesFixture()
    const original = JSON.stringify(f.rows[0])
    f.slots.set("skipped", {
        id: "skipped",
        ruleId: f.rule.id,
        scheduledFor: new Date("2028-11-28T00:00:00Z"),
        transactionId: null,
        skippedAt: new Date(),
        createdAt: new Date(),
    })
    await f.save(
        f.input(1, {
            editScope: "FUTURE",
            date: "2026-12-31",
            repeat: { ...ruleInput(f.rule), frequency: "MONTHLY", endAfter: 5 },
        }),
        1
    )
    assert.equal(JSON.stringify(f.rows[0]), original)
    const branch = [...f.rules.values()].find((rule) => rule.id !== f.rule.id)
    assert.ok(f.rules.get(f.rule.id).stoppedAt)
    const branchSlots = [...f.slots.values()]
        .filter((s) => s.ruleId === branch.id)
        .sort((a, b) => a.scheduledFor - b.scheduledFor)
    assert.deepEqual(
        branchSlots.map((s) => s.scheduledFor.toISOString().slice(0, 10)),
        ["2026-12-31", "2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]
    )
    assert.equal(branchSlots[2].transactionId, null)
    assert.ok(branchSlots[2].skippedAt)
    assert.equal(branch.nextOccurrenceAt, null)
    assert.equal(f.rows.length, 5) // original head, two existing tail, two new Pending copies
    assert.ok(f.rows.slice(3).every((row) => row.status === "PENDING"))
    const { generateRule } = await import("../../src/lib/recurrence-engine.ts")
    assert.equal(await generateRule(f.tx, branch.id, "actor", "account"), 0)
    assert.equal(f.rows.length, 5)
})

test("ending-only continuations preserve month-end dates, and later extensions never regenerate the earlier branch", async () => {
    const f = liveSeriesFixture()
    Object.assign(f.rule, {
        frequency: "MONTHLY",
        startsAt: new Date("2026-01-31T00:00:00Z"),
        endAfter: 6,
    })
    Object.assign(f.rules.get(f.rule.id), f.rule)
    f.slots.clear()
    for (const [index, date] of [
        "2026-01-31",
        "2026-02-28",
        "2026-03-31",
    ].entries()) {
        const row = f.rows[index]
        row.occurredAt = new Date(date + "T00:00:00Z")
        row.occurrence.scheduledFor = row.occurredAt
        f.slots.set(date, {
            id: `slot-${row.id}`,
            ruleId: f.rule.id,
            transactionId: row.id,
            scheduledFor: row.occurredAt,
            skippedAt: null,
            createdAt: new Date(),
        })
    }
    const original = JSON.stringify(f.rows[0])
    await f.save(
        f.input(1, {
            editScope: "FUTURE",
            repeat: { ...ruleInput(f.rule), endAfter: 7 },
        }),
        1
    )
    const branch = [...f.rules.values()].find((rule) => rule.id !== f.rule.id)
    const branchDates = () =>
        [...f.slots.values()]
            .filter((s) => s.ruleId === branch.id)
            .map((s) => s.scheduledFor.toISOString().slice(0, 10))
            .sort()
    assert.deepEqual(branchDates(), [
        "2026-02-28",
        "2026-03-31",
        "2026-04-30",
        "2026-05-31",
        "2026-06-30",
        "2026-07-31",
        "2026-08-31",
    ])
    const context = {
        accountId: "account",
        userId: "actor",
        ownerId: "owner",
        transactionId: f.rows[1].id,
    }
    await updateRuleSchedule(
        f.tx,
        { ...branch },
        { ...ruleInput(branch), endAfter: 2 },
        context
    )
    assert.deepEqual(branchDates(), ["2026-02-28"])
    await updateRuleSchedule(
        f.tx,
        { ...branch },
        { ...ruleInput(branch), endAfter: 8 },
        context
    )
    assert.equal(branchDates().length, 7)
    assert.equal(branchDates()[0], "2026-02-28")
    assert.equal(JSON.stringify(f.rows[0]), original)
    assert.equal(
        f.rows.filter(
            (row) => row.occurredAt.toISOString().slice(0, 10) === "2026-01-31"
        ).length,
        1
    )
})

test("a new cadence anchors to the selected payment's visible date after an individual date override", async () => {
    const f = fixture()
    f.rows[1].occurredAt = new Date("2026-12-05T00:00:00Z")
    await f.save(
        f.input(1, {
            editScope: "FUTURE",
            repeat: { ...ruleInput(f.rule), frequency: "MONTHLY" },
        }),
        1
    )
    assert.deepEqual(
        f.writes.audits.map((a) => a.snapshot.after.date),
        ["2026-12-05", "2027-01-05"]
    )
    assert.equal(
        f.writes.ruleCreates[0].startsAt.toISOString().slice(0, 10),
        "2026-12-05"
    )
})
