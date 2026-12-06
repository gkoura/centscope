import { categoryEntryWhere } from "@/lib/category-filter"
import "server-only"

import {
    financialAccess,
    lockFinancialAccess,
    sharedAuditContext,
} from "@/lib/financial-access"
import { createHash, randomUUID } from "node:crypto"
import { Prisma } from "@/generated/prisma/client"
import { requireVerifiedSession } from "@/lib/auth/session"
import { prisma } from "@/lib/prisma"
import { nextDay } from "@/lib/account-period"
import {
    walletFilterIds,
    type TransactionFilters,
} from "@/lib/transaction-filters"
import type { TransactionInput } from "@/lib/transaction-input"
import { validSpread } from "@/lib/expense-spread"

import {
    createRuleForTransaction,
    updateSeries,
    updateRuleSchedule,
    ruleInput,
    repeatEndingChanged,
} from "@/lib/recurrence-engine"
import { validRepeat } from "@/lib/recurrence-input"

import { deleteRecurringSelection } from "@/lib/recurring-deletion"
import { transactionView, transactionViewInclude } from "@/lib/transaction-view"
import { isTransferReference, deleteOwnedTransfer } from "@/lib/transfers"
import type { DeleteScope } from "@/lib/transaction-deletion-input"

import {
    allocationsOf,
    allocationTotal,
    entryAllocations,
} from "@/lib/transaction-allocations"
import {
    normalizedAllocationInput,
    signedEntryTotal,
    availableExpenseIncomeEntries,
    writeExpenseEntries,
} from "@/lib/expense-income-core"
import { lockAllocations } from "@/lib/transfer-core"

function checkedInput(input: TransactionInput) {
    try {
        return normalizedAllocationInput(input)
    } catch (error) {
        throw new TransactionWriteError(
            error instanceof Error ? error.message : "Check the wallet amounts."
        )
    }
}
export class TransactionWriteError extends Error {}

function validateExpenseSpread(input: TransactionInput) {
    if (
        input.spread &&
        (input.type !== "EXPENSE" || !validSpread(input.spread))
    )
        throw new TransactionWriteError(
            "Only expenses can be spread over 2–120 valid months."
        )
}

// Request keys belong to the original creator even when a different member deletes the entry.
function deletedByCreator(userId: string): Prisma.TransactionChangeWhereInput {
    return {
        OR: [
            { snapshot: { path: ["createdById"], equals: userId } },
            {
                actorId: userId,
                snapshot: { path: ["createdById"], equals: Prisma.DbNull },
            },
        ],
    }
}

async function insertTransaction(
    tx: Prisma.TransactionClient,
    input: TransactionInput,
    userId: string,
    walletOwnerId: string
) {
    validateExpenseSpread(input)
    if (input.repeat && !validRepeat(input.repeat, input.date))
        throw new TransactionWriteError("Choose a valid repeat schedule.")
    const { requestId, ...payload } = input
    const fingerprint = createHash("sha256")
        .update(JSON.stringify(payload))
        .digest("hex")
    const idempotencyKey = `manual:${requestId}`
    await lockAllocations(
        tx,
        allocationsOf(input).map((e) => e.accountWalletId)
    )
    const allocations = await tx.$queryRaw<{ id: string; currency: string }[]>`
            SELECT aw.id, w.currency FROM account_wallet aw JOIN wallet w ON w.id = aw."walletId"
            WHERE aw.id IN (${Prisma.join(allocationsOf(input).map((e) => e.accountWalletId))}) AND aw."financialAccountId" = ${input.financialAccountId}
              AND aw."archivedAt" IS NULL AND w."archivedAt" IS NULL AND w."ownerId" = ${walletOwnerId}
            FOR UPDATE OF aw, w
        `
    if (
        allocations.length !== allocationsOf(input).length ||
        new Set(allocations.map((e) => e.currency)).size !== 1
    )
        throw new TransactionWriteError(
            "Choose active wallets in this account using the same currency."
        )
    const category = await tx.category.findFirst({
        where: {
            id: input.categoryId,
            financialAccountId: input.financialAccountId,
            type: input.type,
            archivedAt: null,
            OR: [{ parentId: null }, { parent: { archivedAt: null } }],
        },
        select: { id: true },
    })
    if (!category)
        throw new TransactionWriteError(
            "Choose an active category of the correct type in this account."
        )
    const existing = await tx.transaction.findUnique({
        where: {
            createdById_idempotencyKey: {
                createdById: userId,
                idempotencyKey,
            },
        },
        select: {
            changes: {
                where: { action: "CREATED" },
                select: { snapshot: true },
                take: 1,
            },
        },
    })
    if (existing) {
        const snapshot = existing.changes[0]?.snapshot
        if (
            !snapshot ||
            typeof snapshot !== "object" ||
            Array.isArray(snapshot) ||
            snapshot.requestFingerprint !== fingerprint
        )
            throw new TransactionWriteError(
                "This form was already used. Reload the page to create another transaction."
            )
        return
    }
    const deleted = await tx.transactionChange.findFirst({
        where: {
            ...deletedByCreator(userId),
            action: "DELETED",
            snapshot: { path: ["idempotencyKey"], equals: idempotencyKey },
        },
        select: { id: true },
    })
    if (deleted)
        throw new TransactionWriteError(
            "This transaction was deleted. Reload to create a new transaction."
        )
    const amount = new Prisma.Decimal(input.amount)
    const signedAmount = input.type === "EXPENSE" ? amount.negated() : amount
    const transaction = await tx.transaction.create({
        data: {
            type: input.type,
            name: input.name,
            notes: input.notes,
            status: input.status,
            occurredAt: new Date(`${input.date}T00:00:00.000Z`),
            createdById: userId,
            idempotencyKey,
            expenseSpread: input.spread ? { create: input.spread } : undefined,
            entries: {
                create: allocationsOf(input).map((e) => ({
                    accountWalletId: e.accountWalletId,
                    financialAccountId: input.financialAccountId,
                    categoryId: input.categoryId,
                    amount: new Prisma.Decimal(e.amount).mul(
                        input.type === "EXPENSE" ? -1 : 1
                    ),
                })),
            },
        },
        select: { id: true },
    })
    await createRuleForTransaction(tx, input, transaction.id, userId)
    await tx.transactionChange.create({
        data: {
            transactionId: transaction.id,
            liveTransactionId: transaction.id,
            actorId: userId,
            action: "CREATED",
            snapshot: {
                ...payload,
                ...(walletOwnerId !== userId && {
                    sharedAccountId: input.financialAccountId,
                }),
                amount: signedAmount.toFixed(2),
                currency: allocations[0].currency,
                version: 1,
                requestFingerprint: fingerprint,
            },
        },
    })
}

export async function createOwnedTransaction(input: TransactionInput) {
    input = checkedInput(input)
    const { user } = await requireVerifiedSession()
    await prisma.$transaction(
        async (tx) => {
            const walletOwnerId = await lockFinancialAccess(
                tx,
                input.financialAccountId,
                user.id
            )
            await insertTransaction(tx, input, user.id, walletOwnerId)
        },
        { timeout: 15_000 }
    )
}

export async function importOwnedTransactions(
    inputs: TransactionInput[],
    start = 0
) {
    const { user } = await requireVerifiedSession()
    if (
        !inputs.length ||
        inputs.length > 50 ||
        inputs.some(
            (input) => input.financialAccountId !== inputs[0].financialAccountId
        )
    )
        throw new TransactionWriteError(
            "Import between 1 and 50 transactions per batch into one account."
        )
    return prisma.$transaction(
        async (tx) => {
            const ownerId = await lockFinancialAccess(
                tx,
                inputs[0].financialAccountId,
                user.id
            )
            const prepared = inputs.map((input, index) => {
                const { requestId, ...payload } = input
                return {
                    input,
                    payload,
                    index,
                    id: randomUUID(),
                    key: `manual:${requestId}`,
                    fingerprint: createHash("sha256")
                        .update(JSON.stringify(payload))
                        .digest("hex"),
                }
            })
            if (
                new Set(prepared.map((row) => row.key)).size !== prepared.length
            )
                throw new TransactionWriteError(
                    "Duplicate row identifiers in this batch."
                )
            const existing = await tx.transaction.findMany({
                where: {
                    createdById: user.id,
                    idempotencyKey: { in: prepared.map((row) => row.key) },
                },
                select: {
                    idempotencyKey: true,
                    changes: {
                        where: { action: "CREATED" },
                        take: 1,
                        select: { snapshot: true },
                    },
                },
            })
            const deleted = await tx.transactionChange.findMany({
                where: {
                    ...deletedByCreator(user.id),
                    action: "DELETED",
                    AND: [
                        {
                            snapshot: {
                                path: ["financialAccountId"],
                                equals: inputs[0].financialAccountId,
                            },
                        },
                        {
                            OR: prepared.map((row) => ({
                                snapshot: {
                                    path: ["idempotencyKey"],
                                    equals: row.key,
                                },
                            })),
                        },
                    ],
                },
                select: { snapshot: true },
            })
            const saved = new Map(
                existing.map((row) => [
                    row.idempotencyKey,
                    row.changes[0]?.snapshot,
                ])
            )
            for (const { snapshot } of deleted) {
                if (
                    snapshot &&
                    typeof snapshot === "object" &&
                    !Array.isArray(snapshot) &&
                    typeof snapshot.idempotencyKey === "string"
                )
                    saved.set(snapshot.idempotencyKey, snapshot)
            }
            const pending = prepared.filter((row) => {
                if (!saved.has(row.key)) return true
                const snapshot = saved.get(row.key)
                if (
                    !snapshot ||
                    typeof snapshot !== "object" ||
                    Array.isArray(snapshot) ||
                    snapshot.requestFingerprint !== row.fingerprint
                )
                    throw new TransactionWriteError(
                        `Row ${start + row.index + 2} conflicts with a previously imported row. Earlier batches remain saved.`
                    )
                return false
            })
            if (!pending.length)
                return { imported: 0, skipped: prepared.length }
            const walletIds = [
                ...new Set(pending.map((row) => row.input.accountWalletId)),
            ].sort()
            const allocations = await tx.$queryRaw<
                { id: string; currency: string }[]
            >`
            SELECT aw.id, w.currency FROM account_wallet aw JOIN wallet w ON w.id = aw."walletId"
            WHERE aw.id IN (${Prisma.join(walletIds)}) AND aw."financialAccountId" = ${inputs[0].financialAccountId}
                AND aw."archivedAt" IS NULL AND w."archivedAt" IS NULL AND w."ownerId" = ${ownerId}
            ORDER BY aw.id FOR UPDATE OF aw, w
        `
            const wallets = new Map(
                allocations.map((row) => [row.id, row.currency])
            )
            const categories = await tx.category.findMany({
                where: {
                    id: {
                        in: [
                            ...new Set(
                                pending.map((row) => row.input.categoryId)
                            ),
                        ],
                    },
                    financialAccountId: inputs[0].financialAccountId,
                    archivedAt: null,
                    OR: [{ parentId: null }, { parent: { archivedAt: null } }],
                },
                select: { id: true, type: true },
            })
            const categoryTypes = new Map(
                categories.map((row) => [row.id, row.type])
            )
            for (const row of pending) {
                if (
                    !wallets.has(row.input.accountWalletId) ||
                    categoryTypes.get(row.input.categoryId) !== row.input.type
                )
                    throw new TransactionWriteError(
                        `Row ${start + row.index + 2}: its wallet or category is no longer available. Earlier batches remain saved.`
                    )
            }
            await tx.transaction.createMany({
                data: pending.map(({ id, key, input }) => ({
                    id,
                    idempotencyKey: key,
                    createdById: user.id,
                    name: input.name,
                    notes: input.notes,
                    type: input.type,
                    status: input.status,
                    occurredAt: new Date(`${input.date}T00:00:00.000Z`),
                })),
            })
            const amount = (input: TransactionInput) =>
                new Prisma.Decimal(input.amount).mul(
                    input.type === "EXPENSE" ? -1 : 1
                )
            await tx.ledgerEntry.createMany({
                data: pending.map(({ id, input }) => ({
                    id: randomUUID(),
                    transactionId: id,
                    financialAccountId: input.financialAccountId,
                    accountWalletId: input.accountWalletId,
                    categoryId: input.categoryId,
                    amount: amount(input),
                })),
            })
            await tx.transactionChange.createMany({
                data: pending.map(({ id, payload, input, fingerprint }) => ({
                    id: randomUUID(),
                    transactionId: id,
                    liveTransactionId: id,
                    actorId: user.id,
                    action: "CREATED",
                    snapshot: {
                        ...payload,
                        ...sharedAuditContext(
                            ownerId,
                            user.id,
                            input.financialAccountId
                        ),
                        amount: amount(input).toFixed(2),
                        currency: wallets.get(input.accountWalletId)!,
                        version: 1,
                        requestFingerprint: fingerprint,
                    },
                })),
            })
            return {
                imported: pending.length,
                skipped: prepared.length - pending.length,
            }
        },
        { timeout: 15_000, maxWait: 10_000 }
    )
}

export async function changeOwnedTransactionStatus(input: {
    financialAccountId: string
    transactionId: string
    status: "POSTED" | "PENDING"
    expectedVersion: number
}) {
    const { user } = await requireVerifiedSession()
    await prisma.$transaction(
        async (tx) => {
            const walletOwnerId = await lockFinancialAccess(
                tx,
                input.financialAccountId,
                user.id
            )
            const transaction = await tx.transaction.findFirst({
                where: {
                    id: input.transactionId,
                    type: { in: ["OPENING_BALANCE", "EXPENSE", "INCOME"] },
                    entries: {
                        some: { financialAccountId: input.financialAccountId },
                    },
                },
                select: {
                    id: true,
                    type: true,
                    status: true,
                    version: true,
                    entries: {
                        select: {
                            financialAccountId: true,
                            accountWalletId: true,
                            amount: true,
                            accountWallet: {
                                select: {
                                    archivedAt: true,
                                    wallet: {
                                        select: {
                                            ownerId: true,
                                            archivedAt: true,
                                            currency: true,
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
            })
            const entry = transaction?.entries[0]
            if (
                !transaction ||
                !entry ||
                (transaction.type === "OPENING_BALANCE" &&
                    transaction.entries.length !== 1) ||
                !availableExpenseIncomeEntries(
                    transaction.entries,
                    input.financialAccountId,
                    walletOwnerId
                )
            )
                throw new TransactionWriteError(
                    "This transaction is unavailable."
                )
            await lockAllocations(
                tx,
                transaction.entries.map((e) => e.accountWalletId)
            )
            if (transaction.version !== input.expectedVersion) {
                if (
                    transaction.version === input.expectedVersion + 1 &&
                    transaction.status === input.status
                )
                    return
                throw new TransactionWriteError(
                    "This transaction changed. Refresh the page before trying again."
                )
            }
            if (transaction.status === input.status) return
            const updated = await tx.transaction.updateMany({
                where: { id: transaction.id, version: input.expectedVersion },
                data: { status: input.status, version: { increment: 1 } },
            })
            if (updated.count !== 1)
                throw new TransactionWriteError(
                    "This transaction changed. Refresh the page before trying again."
                )
            const recurring = await tx.recurrenceOccurrence.findUnique({
                where: { transactionId: transaction.id },
                select: { ruleId: true },
            })
            if (recurring)
                await tx.recurrenceRule.update({
                    where: { id: recurring.ruleId },
                    data: { version: { increment: 1 } },
                })
            await tx.transactionChange.create({
                data: {
                    transactionId: transaction.id,
                    liveTransactionId: transaction.id,
                    actorId: user.id,
                    action: "STATUS_CHANGED",
                    snapshot: {
                        ...(walletOwnerId !== user.id && {
                            sharedAccountId: input.financialAccountId,
                        }),
                        financialAccountId: input.financialAccountId,
                        accountWalletId: entry.accountWalletId,
                        type: transaction.type,
                        amount: signedEntryTotal(transaction.entries),
                        allocations: entryAllocations(transaction.entries),
                        currency: entry.accountWallet.wallet.currency,
                        before: {
                            status: transaction.status,
                            version: transaction.version,
                        },
                        after: {
                            status: input.status,
                            version: transaction.version + 1,
                        },
                    },
                },
            })
        },
        { timeout: 15_000 }
    )
}

export async function listOwnedAccountTransactions(
    financialAccountId: string,
    filters: TransactionFilters = {}
) {
    const { ownerId } = await financialAccess(financialAccountId)
    const selectedWallets = walletFilterIds(filters.wallet)
    const qualifying: Prisma.LedgerEntryWhereInput = {
        financialAccountId,
        accountWallet: {
            financialAccount: { ownerId, archivedAt: null },
            wallet: { ownerId: ownerId },
        },
        ...(selectedWallets.length
            ? { accountWalletId: { in: selectedWallets } }
            : {}),
        ...categoryEntryWhere(filters.category),
    }
    const rows = await prisma.$transaction(
        (tx) =>
            tx.transaction.findMany({
                where: {
                    entries: { some: qualifying },
                    ...(filters.type ? { type: filters.type } : {}),
                    ...(filters.status ? { status: filters.status } : {}),
                    ...(filters.q
                        ? {
                              OR: [
                                  {
                                      name: {
                                          contains: filters.q,
                                          mode: "insensitive",
                                      },
                                  },
                                  {
                                      notes: {
                                          contains: filters.q,
                                          mode: "insensitive",
                                      },
                                  },
                              ],
                          }
                        : {}),
                    ...(filters.from || filters.to
                        ? {
                              occurredAt: {
                                  ...(filters.from
                                      ? {
                                            gte: new Date(
                                                `${filters.from}T00:00:00Z`
                                            ),
                                        }
                                      : {}),
                                  ...(filters.to
                                      ? {
                                            lt: nextDay(filters.to),
                                        }
                                      : {}),
                              },
                          }
                        : {}),
                },
                include: transactionViewInclude,
                orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
            }),
        { isolationLevel: "RepeatableRead", maxWait: 10_000, timeout: 15_000 }
    )
    return {
        transactions: rows.map((row) =>
            transactionView(row, financialAccountId, ownerId, selectedWallets)
        ),
    }
}

// Keep history private to the current account and send only reusable details.
export async function listOwnedTransactionSuggestions(
    financialAccountId: string
) {
    const { ownerId } = await financialAccess(financialAccountId)
    const entries = await prisma.ledgerEntry.findMany({
        where: {
            financialAccountId,
            accountWallet: {
                financialAccount: { ownerId, archivedAt: null },
                wallet: { ownerId: ownerId },
            },
            transaction: { type: { in: ["EXPENSE", "INCOME"] } },
            category: {
                financialAccountId,
                archivedAt: null,
                OR: [{ parentId: null }, { parent: { archivedAt: null } }],
            },
        },
        select: {
            id: true,
            transaction: { select: { name: true, type: true } },
            category: {
                select: {
                    id: true,
                    name: true,
                    type: true,
                    parentId: true,
                    parent: { select: { name: true } },
                },
            },
        },
        orderBy: [{ transaction: { createdAt: "desc" } }, { id: "desc" }],
        take: 500,
    })
    const seen = new Set<string>()
    const suggestions: import("@/lib/transaction-input").TransactionSuggestion[] =
        []
    for (const entry of entries) {
        const { category, transaction } = entry
        if (
            !category ||
            (transaction.type !== "EXPENSE" && transaction.type !== "INCOME") ||
            category.type !== transaction.type
        )
            continue
        const key = JSON.stringify([
            transaction.type,
            transaction.name.trim().toLocaleLowerCase(),
            category.id,
        ])
        if (seen.has(key)) continue
        seen.add(key)
        suggestions.push({
            id: entry.id,
            name: transaction.name,
            type: transaction.type,
            categoryId: category.parentId ?? category.id,
            subcategoryId: category.parentId ? category.id : null,
            categoryLabel: category.parent
                ? `${category.parent.name} / ${category.name}`
                : category.name,
        })
    }
    return suggestions
}

export async function getOwnedEditableTransaction(
    financialAccountId: string,
    transactionId: string
) {
    const { ownerId } = await financialAccess(financialAccountId)
    const row = await prisma.transaction.findFirst({
        where: {
            id: transactionId,
            type: { in: ["EXPENSE", "INCOME"] },
            entries: {
                some: {
                    financialAccountId,
                    accountWallet: {
                        financialAccount: {
                            ownerId,
                            archivedAt: null,
                        },
                        archivedAt: null,
                        wallet: { ownerId, archivedAt: null },
                    },
                },
            },
        },
        include: {
            entries: {
                include: { accountWallet: { include: { wallet: true } } },
            },
            expenseSpread: true,
            occurrence: {
                include: {
                    rule: {
                        include: {
                            _count: {
                                select: {
                                    occurrences: {
                                        where: { transactionId: { not: null } },
                                    },
                                },
                            },
                        },
                    },
                },
            },
        },
    })
    if (
        !row ||
        !availableExpenseIncomeEntries(row.entries, financialAccountId, ownerId)
    )
        return null
    const futureCount = row.occurrence
        ? await prisma.recurrenceOccurrence.count({
              where: {
                  ruleId: row.occurrence.ruleId,
                  transactionId: { not: null },
                  scheduledFor: { gte: row.occurrence.scheduledFor },
              },
          })
        : 0
    return {
        recurrence: row.occurrence
            ? {
                  totalCount: row.occurrence.rule._count.occurrences,
                  futureCount,
                  ruleId: row.occurrence.ruleId,
                  ruleVersion: row.occurrence.rule.version,
                  startsOn: row.occurrence.rule.startsAt
                      .toISOString()
                      .slice(0, 10),
                  scheduledFor: row.occurrence.scheduledFor
                      .toISOString()
                      .slice(0, 10),
                  frequency: row.occurrence.rule.frequency,
                  interval: row.occurrence.rule.interval,
                  timezone: row.occurrence.rule.timezone,
                  endsOn:
                      row.occurrence.rule.endsAt?.toISOString().slice(0, 10) ??
                      null,
                  endAfter: row.occurrence.rule.endAfter,
                  occurrenceStatus: "PENDING" as const,
              }
            : null,
        spread: row.expenseSpread
            ? {
                  startMonth: row.expenseSpread.startMonth,
                  monthCount: row.expenseSpread.monthCount,
              }
            : null,
        id: row.id,
        version: row.version,
        name: row.name,
        type: row.type as "EXPENSE" | "INCOME",
        status: row.status,
        date: row.occurredAt.toISOString().slice(0, 10),
        notes: row.notes ?? "",
        amount: allocationTotal(entryAllocations(row.entries)),
        allocations: entryAllocations(row.entries),
        accountWalletId: row.entries[0].accountWalletId,
        categoryId: row.entries[0].categoryId ?? "",
    }
}

export async function updateOwnedTransaction(
    input: TransactionInput,
    transactionId: string,
    expectedVersion: number
) {
    input = checkedInput(input)
    const { user } = await requireVerifiedSession()
    validateExpenseSpread(input)
    await prisma.$transaction(
        async (tx) => {
            const walletOwnerId = await lockFinancialAccess(
                tx,
                input.financialAccountId,
                user.id
            )
            if (input.editScope && input.editScope !== "ONLY") {
                await updateSeries(
                    tx,
                    input,
                    transactionId,
                    expectedVersion,
                    user.id,
                    walletOwnerId
                )
                return
            }
            const previous = await tx.transaction.findFirst({
                where: {
                    id: transactionId,
                    type: { in: ["EXPENSE", "INCOME"] },
                    entries: {
                        some: { financialAccountId: input.financialAccountId },
                    },
                },
                include: {
                    expenseSpread: true,
                    occurrence: { include: { rule: true } },
                    entries: {
                        include: {
                            accountWallet: { include: { wallet: true } },
                        },
                    },
                },
            })
            const entry = previous?.entries[0]
            if (
                !previous ||
                !entry ||
                !availableExpenseIncomeEntries(
                    previous.entries,
                    input.financialAccountId,
                    walletOwnerId
                )
            )
                throw new TransactionWriteError(
                    "This transaction is unavailable."
                )
            if (previous.version !== expectedVersion)
                throw new TransactionWriteError(
                    "This transaction changed. Reload it before saving your edits."
                )
            if (previous.occurrence && !input.editScope)
                throw new TransactionWriteError(
                    "Choose whether to update this occurrence, this and future occurrences, or all occurrences."
                )
            const rule = previous.occurrence?.rule
            if (
                input.repeatEnding &&
                (!rule || rule.version !== input.expectedRuleVersion)
            )
                throw new TransactionWriteError(
                    "This repeat series changed. Reload before editing its ending."
                )
            const settings = rule
                ? { ...ruleInput(rule), ...(input.repeatEnding ?? {}) }
                : null
            if (
                settings &&
                !validRepeat(
                    settings,
                    rule!.startsAt.toISOString().slice(0, 10)
                )
            )
                throw new TransactionWriteError(
                    "Choose a valid repeat ending from the series’ original start date."
                )
            // Serialize wallet ownership/currency checks with competing wallet changes.
            await lockAllocations(tx, [
                ...previous.entries.map((e) => e.accountWalletId),
                ...allocationsOf(input).map((e) => e.accountWalletId),
            ])
            const [wallet, category] = await Promise.all([
                tx.accountWallet.findFirst({
                    where: {
                        id: input.accountWalletId,
                        financialAccountId: input.financialAccountId,
                        archivedAt: null,
                        wallet: { ownerId: walletOwnerId, archivedAt: null },
                    },
                    include: { wallet: true },
                }),
                tx.category.findFirst({
                    where: {
                        id: input.categoryId,
                        financialAccountId: input.financialAccountId,
                        type: input.type,
                        archivedAt: null,
                        OR: [
                            { parentId: null },
                            { parent: { archivedAt: null } },
                        ],
                    },
                }),
            ])
            if (!wallet || !category)
                throw new TransactionWriteError(
                    "Choose an available wallet and an active category of the matching type."
                )
            if (wallet.wallet.currency !== entry.accountWallet.wallet.currency)
                throw new TransactionWriteError(
                    "Choose a wallet in the original currency. Cross-currency corrections are not supported."
                )
            if (allocationsOf(input).length > 1) {
                const wallets = await tx.accountWallet.findMany({
                    where: {
                        id: {
                            in: allocationsOf(input).map(
                                (e) => e.accountWalletId
                            ),
                        },
                        financialAccountId: input.financialAccountId,
                        archivedAt: null,
                        wallet: {
                            ownerId: walletOwnerId,
                            archivedAt: null,
                            currency: wallet.wallet.currency,
                        },
                    },
                    select: { id: true },
                })
                if (wallets.length !== allocationsOf(input).length)
                    throw new TransactionWriteError(
                        "Choose active wallets in the original currency and account."
                    )
            }
            const amount = new Prisma.Decimal(input.amount).mul(
                input.type === "EXPENSE" ? -1 : 1
            )
            await tx.transaction.update({
                where: { id: transactionId, version: expectedVersion },
                data: {
                    name: input.name,
                    notes: input.notes,
                    type: input.type,
                    status: input.status,
                    occurredAt: new Date(`${input.date}T00:00:00.000Z`),
                    version: { increment: 1 },
                },
            })
            if (input.type === "EXPENSE" && input.spread) {
                await tx.expenseSpread.upsert({
                    where: { transactionId },
                    create: { transactionId, ...input.spread },
                    update: input.spread,
                })
            } else {
                await tx.expenseSpread.deleteMany({ where: { transactionId } })
            }
            await writeExpenseEntries(
                tx,
                transactionId,
                input.financialAccountId,
                input.type,
                input.categoryId,
                input,
                previous.entries
            )
            const occurrence = await tx.recurrenceOccurrence.findUnique({
                where: { transactionId },
            })
            if (!occurrence && input.repeat) {
                if (!validRepeat(input.repeat, input.date))
                    throw new TransactionWriteError(
                        "Choose a valid repeat schedule."
                    )
                await createRuleForTransaction(
                    tx,
                    input,
                    transactionId,
                    user.id
                )
            }
            const snapshot = (value: {
                name: string
                notes: string | null
                type: string
                status: string
                date: string
                amount: string
                allocations: import("@/lib/transaction-allocations").TransactionAllocation[]
                accountWalletId: string
                categoryId: string | null
                version: number
                spread: { startMonth: string; monthCount: number } | null
            }) => ({
                ...value,
                financialAccountId: input.financialAccountId,
                currency: wallet.wallet.currency,
            })
            await tx.transactionChange.create({
                data: {
                    transactionId,
                    liveTransactionId: transactionId,
                    actorId: user.id,
                    action: "UPDATED",
                    snapshot: {
                        ...(walletOwnerId !== user.id && {
                            sharedAccountId: input.financialAccountId,
                        }),
                        recurrenceRuleId: occurrence?.ruleId ?? null,
                        repeatCreated: !occurrence
                            ? (input.repeat ?? null)
                            : null,
                        before: snapshot({
                            spread: previous.expenseSpread
                                ? {
                                      startMonth:
                                          previous.expenseSpread.startMonth,
                                      monthCount:
                                          previous.expenseSpread.monthCount,
                                  }
                                : null,
                            name: previous.name,
                            notes: previous.notes,
                            type: previous.type,
                            status: previous.status,
                            date: previous.occurredAt
                                .toISOString()
                                .slice(0, 10),
                            amount: signedEntryTotal(previous.entries),
                            allocations: entryAllocations(previous.entries),
                            accountWalletId: entry.accountWalletId,
                            categoryId: entry.categoryId,
                            version: previous.version,
                        }),
                        after: snapshot({
                            spread:
                                input.type === "EXPENSE"
                                    ? (input.spread ?? null)
                                    : null,
                            name: input.name,
                            notes: input.notes,
                            type: input.type,
                            status: input.status,
                            date: input.date,
                            amount: amount.toFixed(2),
                            allocations: allocationsOf(input),
                            accountWalletId: input.accountWalletId,
                            categoryId: input.categoryId,
                            version: expectedVersion + 1,
                        }),
                    },
                },
            })
            if (occurrence && rule) {
                if (repeatEndingChanged(ruleInput(rule), settings!))
                    await updateRuleSchedule(tx, rule, settings!, {
                        accountId: input.financialAccountId,
                        userId: user.id,
                        ownerId: walletOwnerId,
                        transactionId,
                    })
                else
                    await tx.recurrenceRule.update({
                        where: { id: rule.id },
                        data: { version: { increment: 1 } },
                    })
            }
        },
        { timeout: 15_000 }
    )
}

export async function deleteOwnedTransaction(input: {
    financialAccountId: string
    transactionId: string
    expectedVersion: number
    scope?: DeleteScope
    expectedSnapshot?: string
}) {
    const { user } = await requireVerifiedSession()
    if (
        await isTransferReference(input.financialAccountId, input.transactionId)
    )
        return deleteOwnedTransfer(input)
    const transferReceipt = await prisma.transactionChange.findFirst({
        where: {
            actorId: user.id,
            action: "DELETED",
            transactionId: input.transactionId,
            snapshot: { path: ["type"], equals: "TRANSFER" },
        },
        select: { id: true },
    })
    if (transferReceipt) return deleteOwnedTransfer(input)
    await prisma.$transaction(
        async (tx) => {
            const walletOwnerId = await lockFinancialAccess(
                tx,
                input.financialAccountId,
                user.id
            )
            if (
                input.expectedSnapshot ||
                (input.scope && input.scope !== "ONLY")
            ) {
                if (!input.expectedSnapshot)
                    throw new TransactionWriteError(
                        "Preview the recurring deletion before confirming."
                    )
                await deleteRecurringSelection(
                    tx,
                    {
                        financialAccountId: input.financialAccountId,
                        transactionId: input.transactionId,
                        expectedVersion: input.expectedVersion,
                        scope: input.scope ?? "ONLY",
                        expectedSnapshot: input.expectedSnapshot,
                    },
                    user.id
                )
                return
            }
            const transaction = await tx.transaction.findFirst({
                where: {
                    id: input.transactionId,
                    type: { in: ["EXPENSE", "INCOME"] },
                    entries: {
                        some: { financialAccountId: input.financialAccountId },
                    },
                },
                include: {
                    expenseSpread: true,
                    entries: {
                        include: {
                            accountWallet: { include: { wallet: true } },
                            category: { include: { parent: true } },
                        },
                    },
                    changes: {
                        where: { action: "CREATED" },
                        take: 1,
                        select: { snapshot: true },
                    },
                },
            })
            if (!transaction) {
                const deleted = await tx.transactionChange.findFirst({
                    where: {
                        transactionId: input.transactionId,
                        actorId: user.id,
                        action: "DELETED",
                        AND: [
                            {
                                snapshot: {
                                    path: ["financialAccountId"],
                                    equals: input.financialAccountId,
                                },
                            },
                            {
                                snapshot: {
                                    path: ["version"],
                                    equals: input.expectedVersion,
                                },
                            },
                        ],
                    },
                    select: { id: true },
                })
                if (deleted) return
                throw new TransactionWriteError(
                    "This transaction is unavailable."
                )
            }
            const entry = transaction.entries[0]
            if (
                !entry ||
                !availableExpenseIncomeEntries(
                    transaction.entries,
                    input.financialAccountId,
                    walletOwnerId
                )
            )
                throw new TransactionWriteError(
                    "This transaction is unavailable."
                )
            await lockAllocations(
                tx,
                transaction.entries.map((e) => e.accountWalletId)
            )
            if (transaction.version !== input.expectedVersion)
                throw new TransactionWriteError(
                    "This transaction changed. Reload before deleting it."
                )
            const original = transaction.changes[0]?.snapshot
            const fingerprint =
                original &&
                typeof original === "object" &&
                !Array.isArray(original) &&
                typeof original.requestFingerprint === "string"
                    ? original.requestFingerprint
                    : null
            await tx.transactionChange.create({
                data: {
                    transactionId: transaction.id,
                    liveTransactionId: transaction.id,
                    actorId: user.id,
                    action: "DELETED",
                    snapshot: {
                        ...(walletOwnerId !== user.id && {
                            sharedAccountId: input.financialAccountId,
                        }),
                        financialAccountId: input.financialAccountId,
                        createdById: transaction.createdById,
                        idempotencyKey: transaction.idempotencyKey,
                        requestFingerprint: fingerprint,
                        spread: transaction.expenseSpread
                            ? {
                                  startMonth:
                                      transaction.expenseSpread.startMonth,
                                  monthCount:
                                      transaction.expenseSpread.monthCount,
                              }
                            : null,
                        name: transaction.name,
                        notes: transaction.notes,
                        type: transaction.type,
                        status: transaction.status,
                        date: transaction.occurredAt.toISOString().slice(0, 10),
                        version: transaction.version,
                        amount: signedEntryTotal(transaction.entries),
                        allocations: entryAllocations(transaction.entries),
                        currency: entry.accountWallet.wallet.currency,
                        accountWalletId: entry.accountWalletId,
                        walletName: entry.accountWallet.wallet.name,
                        categoryId: entry.categoryId,
                        categoryName: entry.category?.name ?? null,
                        parentCategoryName:
                            entry.category?.parent?.name ?? null,
                    },
                },
            })
            await tx.recurrenceRule.updateMany({
                where: {
                    occurrences: { some: { transactionId: transaction.id } },
                },
                data: { version: { increment: 1 } },
            })
            await tx.recurrenceOccurrence.updateMany({
                where: { transactionId: transaction.id },
                data: { skippedAt: new Date() },
            })
            // Ledger entries cascade; live audit references become null and survive.
            await tx.transaction.delete({
                where: { id: transaction.id, version: input.expectedVersion },
            })
        },
        { timeout: 30_000 }
    )
}

/** Account-wide bounds; category/status/wallet filters do not redefine All time. */
export async function getOwnedAccountTransactionRange(
    financialAccountId: string
) {
    const { ownerId } = await financialAccess(financialAccountId)
    const bounds = await prisma.transaction.aggregate({
        where: {
            entries: {
                some: {
                    financialAccountId,
                    accountWallet: {
                        financialAccount: {
                            ownerId,
                            archivedAt: null,
                        },
                        wallet: { ownerId: ownerId },
                    },
                },
            },
        },
        _min: { occurredAt: true },
        _max: { occurredAt: true },
    })
    return bounds._min.occurredAt && bounds._max.occurredAt
        ? {
              from: bounds._min.occurredAt.toISOString().slice(0, 10),
              to: bounds._max.occurredAt.toISOString().slice(0, 10),
          }
        : null
}
