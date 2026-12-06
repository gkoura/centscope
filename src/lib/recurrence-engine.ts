import {
    allocationsOf,
    allocationTotal,
    entryAllocations,
} from "@/lib/transaction-allocations"
import {
    signedEntryTotal,
    availableExpenseIncomeEntries,
} from "@/lib/expense-income-core"
import { lockAllocations } from "@/lib/transfer-core"
import "server-only"
import { sharedAuditContext } from "@/lib/financial-access"
import { randomUUID } from "node:crypto"
import { Prisma, type RecurrenceRule } from "@/generated/prisma/client"
import type { TransactionInput } from "@/lib/transaction-input"
import { seriesDateChange } from "@/lib/recurrence-reschedule"
import {
    nextSlot,
    creationHorizon,
    firstIndexAfter,
    localToday,
    validRepeat,
    scheduleDate,
    type RepeatInput,
} from "@/lib/recurrence-input"
import { shiftMonth, validSpread } from "@/lib/expense-spread"
import {
    movementInclude,
    movementSnapshot,
    checkMovements,
} from "@/lib/transfer-core"
import {
    RecurrenceError,
    spreadOffset,
    transactionSeriesChanges,
    applyTransactionSeriesChanges,
} from "@/lib/recurrence-edit"

export { RecurrenceError } from "@/lib/recurrence-edit"
export function ruleInput(rule: RecurrenceRule): RepeatInput {
    return {
        frequency: rule.frequency,
        interval: rule.interval,
        timezone: rule.timezone,
        endsOn: rule.endsAt?.toISOString().slice(0, 10) ?? null,
        endAfter: rule.endAfter,
        occurrenceStatus: "PENDING",
    }
}
export { spreadOffset } from "@/lib/recurrence-edit"
export function templateSpread(
    rule: Pick<RecurrenceRule, "spreadMonthCount" | "spreadMonthOffset">,
    date: string
) {
    if (!rule.spreadMonthCount) return null
    const value = {
        startMonth: shiftMonth(date.slice(0, 7), rule.spreadMonthOffset),
        monthCount: rule.spreadMonthCount,
    }
    if (!validSpread(value))
        throw new RecurrenceError(
            "The expense spread extends outside supported dates."
        )
    return value
}
export async function createRuleForTransaction(
    tx: Prisma.TransactionClient,
    input: TransactionInput,
    transactionId: string,
    userId: string
) {
    if (!input.repeat) return
    const next = nextSlot(input.date, input.repeat, 1)
    const rule = await tx.recurrenceRule.create({
        data: {
            createdById: userId,
            type: input.type,
            name: input.name,
            notes: input.notes,
            sourceId: input.accountWalletId,
            amount: input.amount,
            allocations: { create: allocationsOf(input) },
            categoryId: input.categoryId,
            frequency: input.repeat.frequency,
            interval: input.repeat.interval,
            timezone: input.repeat.timezone,
            occurrenceStatus: "PENDING",
            startsAt: new Date(`${input.date}T00:00:00Z`),
            endsAt: input.repeat.endsOn
                ? new Date(`${input.repeat.endsOn}T00:00:00Z`)
                : null,
            endAfter: input.repeat.endAfter,
            nextOccurrenceAt: next ? new Date(`${next}T00:00:00Z`) : null,
            spreadMonthCount: input.spread?.monthCount ?? null,
            spreadMonthOffset: input.spread
                ? spreadOffset(input.date, input.spread.startMonth)
                : 0,
            occurrences: {
                create: {
                    scheduledFor: new Date(`${input.date}T00:00:00Z`),
                    transactionId,
                },
            },
        },
    })
    await generateRule(tx, rule.id, userId, input.financialAccountId)
}
export async function generateRule(
    tx: Prisma.TransactionClient,
    ruleId: string,
    userId: string,
    accountId: string,
    now = new Date()
) {
    const rule = await tx.recurrenceRule.findFirst({
        where: { id: ruleId, source: { financialAccountId: accountId } },
        include: {
            allocations: {
                include: {
                    accountWallet: {
                        include: { wallet: true, financialAccount: true },
                    },
                },
            },
            source: { include: { wallet: true, financialAccount: true } },
            destination: { include: { wallet: true, financialAccount: true } },
            category: { include: { parent: true } },
        },
    })
    if (!rule || rule.pausedAt || rule.stoppedAt || !rule.nextOccurrenceAt)
        return 0
    const ownerId = rule.source.financialAccount.ownerId
    if (
        (rule.type !== "TRANSFER" &&
            (!rule.allocations.length ||
                rule.allocations.some(
                    (e) =>
                        e.accountWallet.archivedAt ||
                        e.accountWallet.wallet.archivedAt ||
                        e.accountWallet.wallet.ownerId !== ownerId ||
                        e.accountWallet.financialAccountId !== accountId ||
                        e.accountWallet.wallet.currency !==
                            rule.source.wallet.currency
                ))) ||
        rule.source.archivedAt ||
        rule.source.wallet.archivedAt ||
        rule.source.wallet.ownerId !== ownerId ||
        rule.source.financialAccount.archivedAt ||
        (rule.type === "TRANSFER"
            ? !rule.destination ||
              rule.destination.archivedAt ||
              rule.destination.wallet.archivedAt ||
              rule.destination.financialAccount.archivedAt ||
              rule.destination.wallet.ownerId !== ownerId ||
              rule.destination.financialAccount.ownerId !== ownerId ||
              rule.destinationId === rule.sourceId ||
              rule.destination.financialAccountId !==
                  rule.source.financialAccountId ||
              rule.categoryId !== null
            : !rule.category ||
              rule.category.archivedAt ||
              rule.category.parent?.archivedAt ||
              rule.category.type !== rule.type ||
              rule.category.financialAccountId !==
                  rule.source.financialAccountId)
    ) {
        await tx.recurrenceRule.update({
            where: { id: rule.id },
            data: { pausedAt: now, version: { increment: 1 } },
        })
        return 0
    }
    const today = localToday(rule.timezone, now),
        start = rule.startsAt.toISOString().slice(0, 10),
        settings = ruleInput(rule)
    const horizon = creationHorizon(start, settings, today)
    let index = rule.nextIndex
    const dates: string[] = []
    let date = nextSlot(start, settings, index)
    while (date && date <= horizon && dates.length < 50) {
        dates.push(date)
        index++
        date = nextSlot(start, settings, index)
    }
    if (!dates.length) return 0
    const existing = await tx.recurrenceOccurrence.findMany({
        where: {
            ruleId: rule.id,
            scheduledFor: { in: dates.map((d) => new Date(`${d}T00:00:00Z`)) },
        },
        select: { scheduledFor: true },
    })
    const seen = new Set(
        existing.map((row) => row.scheduledFor.toISOString().slice(0, 10))
    )
    const pending = dates
        .filter((d) => !seen.has(d))
        .map((d) => ({
            id: randomUUID(),
            date: d,
            spread: templateSpread(rule, d),
        }))
    const amount = new Prisma.Decimal(rule.amount).mul(
        rule.type === "EXPENSE" || rule.type === "TRANSFER" ? -1 : 1
    )
    if (pending.length) {
        await tx.transaction.createMany({
            data: pending.map((row) => ({
                id: row.id,
                type: rule.type,
                name: rule.name,
                notes: rule.notes,
                status: "PENDING",
                occurredAt: new Date(`${row.date}T00:00:00Z`),
                createdById: userId,
                idempotencyKey: `recurring:${rule.id}:${row.date}`,
            })),
        })
        await tx.ledgerEntry.createMany({
            data: pending.flatMap((row) =>
                rule.type === "TRANSFER"
                    ? [
                          {
                              transactionId: row.id,
                              accountWalletId: rule.sourceId,
                              financialAccountId: accountId,
                              categoryId: null,
                              amount,
                          },
                          {
                              transactionId: row.id,
                              accountWalletId: rule.destinationId!,
                              financialAccountId: accountId,
                              categoryId: null,
                              amount: new Prisma.Decimal(
                                  rule.destinationAmount ?? rule.amount
                              ),
                          },
                      ]
                    : rule.allocations.map((e) => ({
                          transactionId: row.id,
                          accountWalletId: e.accountWalletId,
                          financialAccountId: accountId,
                          categoryId: rule.categoryId,
                          amount: e.amount.mul(
                              rule.type === "EXPENSE" ? -1 : 1
                          ),
                      }))
            ),
        })
        await tx.recurrenceOccurrence.createMany({
            data: pending.map((row) => ({
                ruleId: rule.id,
                scheduledFor: new Date(`${row.date}T00:00:00Z`),
                transactionId: row.id,
            })),
        })
        const spreads = pending
            .filter((row) => row.spread)
            .map((row) => ({ transactionId: row.id, ...row.spread! }))
        if (spreads.length) await tx.expenseSpread.createMany({ data: spreads })
        await tx.transactionChange.createMany({
            data: pending.map((row) => ({
                transactionId: row.id,
                liveTransactionId: row.id,
                actorId: userId,
                action: "CREATED",
                snapshot: {
                    ...sharedAuditContext(
                        ownerId,
                        userId,
                        rule.source.financialAccountId
                    ),
                    financialAccountId: rule.source.financialAccountId,
                    financialAccountIds: [
                        ...new Set([
                            rule.source.financialAccountId,
                            ...(rule.destination
                                ? [rule.destination.financialAccountId]
                                : []),
                        ]),
                    ],
                    ...(rule.type === "TRANSFER"
                        ? {
                              entries: [
                                  {
                                      accountWalletId: rule.sourceId,
                                      financialAccountId:
                                          rule.source.financialAccountId,
                                      walletName: rule.source.wallet.name,
                                      currency: rule.source.wallet.currency,
                                      amount: amount.toFixed(2),
                                  },
                                  {
                                      accountWalletId: rule.destinationId!,
                                      financialAccountId:
                                          rule.destination!.financialAccountId,
                                      walletName: rule.destination!.wallet.name,
                                      currency:
                                          rule.destination!.wallet.currency,
                                      amount: new Prisma.Decimal(
                                          rule.destinationAmount ?? rule.amount
                                      ).toFixed(2),
                                  },
                              ],
                          }
                        : {}),
                    ...(rule.type !== "TRANSFER"
                        ? {
                              allocations: rule.allocations.map((e) => ({
                                  accountWalletId: e.accountWalletId,
                                  amount: e.amount.toFixed(2),
                              })),
                          }
                        : {}),
                    accountWalletId: rule.sourceId,
                    categoryId: rule.categoryId,
                    name: rule.name,
                    type: rule.type,
                    notes: rule.notes,
                    status: "PENDING",
                    date: row.date,
                    amount: amount.toFixed(2),
                    currency: rule.source.wallet.currency,
                    version: 1,
                    ruleId: rule.id,
                    scheduledFor: row.date,
                    spread: row.spread,
                },
            })),
        })
    }
    await tx.recurrenceRule.update({
        where: { id: rule.id },
        data: {
            occurrenceStatus: "PENDING",
            nextIndex: index,
            nextOccurrenceAt: date ? new Date(`${date}T00:00:00Z`) : null,
            version: { increment: 1 },
        },
    })
    return pending.length
}

export function repeatEndingChanged(before: RepeatInput, after: RepeatInput) {
    return before.endsOn !== after.endsOn || before.endAfter !== after.endAfter
}

function scheduleEnding(start: string, settings: RepeatInput) {
    return (
        settings.endsOn ??
        (settings.endAfter === null
            ? null
            : scheduleDate(
                  start,
                  settings.frequency,
                  settings.interval,
                  settings.endAfter - 1
              ))
    )
}

/** Caller holds the account lock and has checked the selected occurrence/rule versions. */
export async function updateRuleSchedule(
    tx: Prisma.TransactionClient,
    rule: RecurrenceRule,
    settings: RepeatInput,
    context: {
        accountId: string
        userId: string
        ownerId: string
        transactionId: string
    },
    template: Prisma.RecurrenceRuleUncheckedUpdateInput = {}
) {
    const start = rule.startsAt.toISOString().slice(0, 10)
    // A continuation can retain an earlier calendar anchor for month-end clamping,
    // while its first saved slot marks the beginning of this branch.
    const first = await tx.recurrenceOccurrence.findFirst({
        where: { ruleId: rule.id },
        orderBy: { scheduledFor: "asc" },
    })
    const firstDate = first?.scheduledFor.toISOString().slice(0, 10) ?? start
    const minimumIndex =
        firstDate === start
            ? 0
            : firstIndexAfter(start, settings, firstDate) - 1
    if (!validRepeat(settings, start))
        throw new RecurrenceError(
            "Choose a valid repeat ending on or after the series’ original start date, with at most 10,000 occurrences."
        )
    if (
        (settings.endsOn && settings.endsOn < firstDate) ||
        (settings.endAfter !== null && settings.endAfter <= minimumIndex)
    )
        throw new RecurrenceError(
            "The ending must include the first occurrence of this schedule."
        )
    const before = ruleInput(rule)
    const endingChanged = repeatEndingChanged(before, settings)
    if (endingChanged) {
        await tx.transactionChange.createMany({
            data: [
                {
                    transactionId: context.transactionId,
                    liveTransactionId: context.transactionId,
                    actorId: context.userId,
                    action: "REPEAT_UPDATED",
                    snapshot: {
                        ...sharedAuditContext(
                            context.ownerId,
                            context.userId,
                            context.accountId
                        ),
                        financialAccountId: context.accountId,
                        ruleId: rule.id,
                        startsOn: start,
                        ruleBefore: before,
                        ruleAfter: settings,
                    },
                },
            ],
        })
        const ending = scheduleEnding(start, settings)
        if (ending) {
            const removed = await tx.transaction.findMany({
                where: {
                    status: "PENDING",
                    occurrence: {
                        ruleId: rule.id,
                        scheduledFor: { gt: new Date(`${ending}T00:00:00Z`) },
                    },
                },
                include: {
                    occurrence: true,
                    entries: { include: movementInclude },
                    expenseSpread: true,
                },
            })
            for (const row of removed) {
                if (
                    !row.entries.length ||
                    row.entries.some(
                        (entry) =>
                            entry.financialAccountId !== context.accountId
                    )
                )
                    throw new RecurrenceError(
                        "An affected pending occurrence is unavailable in this account."
                    )
                checkMovements(row.entries, context.ownerId, false)
            }
            const audits = removed.map((row) => ({
                transactionId: row.id,
                liveTransactionId: row.id,
                actorId: context.userId,
                action: "DELETED",
                snapshot: {
                    ...sharedAuditContext(
                        context.ownerId,
                        context.userId,
                        context.accountId
                    ),
                    financialAccountId: context.accountId,
                    ruleId: rule.id,
                    reason: "REPEAT_END_CHANGED",
                    scheduledFor: row
                        .occurrence!.scheduledFor.toISOString()
                        .slice(0, 10),
                    idempotencyKey: row.idempotencyKey,
                    createdById: row.createdById,
                    name: row.name,
                    type: row.type,
                    status: row.status,
                    notes: row.notes,
                    date: row.occurredAt.toISOString().slice(0, 10),
                    version: row.version,
                    entries: row.entries.map(movementSnapshot),
                    spread: row.expenseSpread
                        ? {
                              startMonth: row.expenseSpread.startMonth,
                              monthCount: row.expenseSpread.monthCount,
                          }
                        : null,
                },
            }))
            for (let offset = 0; offset < audits.length; offset += 500)
                await tx.transactionChange.createMany({
                    data: audits.slice(offset, offset + 500),
                })
            if (removed.length) {
                const ids = removed.map((row) => row.id)
                // These are retired schedule slots, not manual deletions/skips. An extension may prepare them again.
                await tx.recurrenceOccurrence.deleteMany({
                    where: { ruleId: rule.id, transactionId: { in: ids } },
                })
                await tx.transaction.deleteMany({
                    where: { id: { in: ids }, status: "PENDING" },
                })
            }
        }
    }
    const latest = await tx.recurrenceOccurrence.findFirst({
        where: { ruleId: rule.id },
        orderBy: { scheduledFor: "desc" },
    })
    const threshold = latest?.scheduledFor.toISOString().slice(0, 10) ?? start
    let nextIndex = firstIndexAfter(start, settings, threshold)
    if (
        endingChanged &&
        settings.frequency === before.frequency &&
        settings.interval === before.interval
    ) {
        const previousEnding = scheduleEnding(start, before)
        const resumeIndex = previousEnding
            ? firstIndexAfter(start, settings, previousEnding)
            : rule.nextIndex
        // A retained posted or manually excluded later slot must not hide holes from an earlier ending.
        nextIndex = Math.min(nextIndex, rule.nextIndex, resumeIndex)
    }
    nextIndex = Math.max(1, minimumIndex, nextIndex)
    const next = nextSlot(start, settings, nextIndex)
    await tx.recurrenceRule.update({
        where: { id: rule.id },
        data: {
            ...template,
            frequency: settings.frequency,
            interval: settings.interval,
            timezone: settings.timezone,
            occurrenceStatus: "PENDING",
            endsAt: settings.endsOn
                ? new Date(`${settings.endsOn}T00:00:00Z`)
                : null,
            endAfter: settings.endAfter,
            nextIndex,
            nextOccurrenceAt: rule.stoppedAt
                ? null
                : next
                  ? new Date(`${next}T00:00:00Z`)
                  : null,
            version: { increment: 1 },
        },
    })
    await generateRule(tx, rule.id, context.userId, context.accountId)
}

export async function updateSeries(
    tx: Prisma.TransactionClient,
    input: TransactionInput,
    transactionId: string,
    expectedVersion: number,
    userId: string,
    ownerId: string
) {
    const selected = await tx.transaction.findFirst({
        where: {
            id: transactionId,
            type: { in: ["EXPENSE", "INCOME"] },
            entries: { some: { financialAccountId: input.financialAccountId } },
        },
        include: {
            occurrence: {
                include: { rule: { include: { allocations: true } } },
            },
        },
    })
    const occurrence = selected?.occurrence,
        rule = occurrence?.rule
    if (
        !selected ||
        !occurrence ||
        !rule ||
        selected.version !== expectedVersion ||
        rule.version !== input.expectedRuleVersion
    )
        throw new RecurrenceError(
            "This series changed. Reload before editing its occurrences."
        )
    if (!input.repeat)
        throw new RecurrenceError(
            "Keep a repeat schedule for series edits. Use Stop on the recurring page to end the series."
        )
    const dateChanged =
        input.date !== selected.occurredAt.toISOString().slice(0, 10)
    const beforeSettings = ruleInput(rule)
    const start = rule.startsAt.toISOString().slice(0, 10)
    const selectedSlot = occurrence.scheduledFor.toISOString().slice(0, 10)
    const selectedIndex =
        selectedSlot === start
            ? 0
            : firstIndexAfter(start, beforeSettings, selectedSlot) - 1
    const future = input.editScope === "FUTURE"
    const cadenceChanged =
        input.repeat.frequency !== rule.frequency ||
        input.repeat.interval !== rule.interval
    const scheduleSlots =
        dateChanged || cadenceChanged
            ? await tx.recurrenceOccurrence.findMany({
                  where: { ruleId: rule.id },
              })
            : []
    const reschedule =
        dateChanged || cadenceChanged
            ? seriesDateChange(
                  start,
                  beforeSettings,
                  input.repeat,
                  selectedSlot,
                  input.date,
                  future ? "FUTURE" : "ALL",
                  scheduleSlots.map((slot) =>
                      slot.scheduledFor.toISOString().slice(0, 10)
                  )
              )
            : null
    // A future-only count is entered as occurrences from the selected payment.
    // Without a new anchor the stored count still includes preceding schedule slots.
    const settings = {
        ...input.repeat,
        endAfter:
            future && !reschedule && input.repeat.endAfter !== null
                ? selectedIndex + input.repeat.endAfter
                : input.repeat.endAfter,
    }
    const split =
        future &&
        (Boolean(reschedule) ||
            settings.timezone !== rule.timezone ||
            repeatEndingChanged(beforeSettings, settings))
    const targetRuleId = split ? randomUUID() : rule.id
    const targetStart = reschedule?.startsOn ?? start
    const effectiveRule = {
        ...rule,
        id: targetRuleId,
        startsAt: new Date(`${targetStart}T00:00:00Z`),
        nextIndex:
            reschedule && future
                ? Math.max(1, rule.nextIndex - selectedIndex)
                : rule.nextIndex,
    }
    if (!validRepeat(settings, targetStart))
        throw new RecurrenceError(
            "Choose a valid repeat ending for the selected schedule."
        )
    if (
        split &&
        settings.endsOn &&
        settings.endsOn < (reschedule?.startsOn ?? selectedSlot)
    )
        throw new RecurrenceError(
            "The ending must include the selected occurrence."
        )
    // Move exclusion rows too, so a revised schedule cannot recreate skipped payments.
    const slotWhere = {
        ruleId: rule.id,
        ...(future ? { scheduledFor: { gte: occurrence.scheduledFor } } : {}),
    }
    const slots = reschedule
        ? scheduleSlots.filter(
              (slot) => !future || slot.scheduledFor >= occurrence.scheduledFor
          )
        : split
          ? await tx.recurrenceOccurrence.findMany({ where: slotWhere })
          : []
    const movedSlots = slots.map((slot) => ({
        ...slot,
        ruleId: targetRuleId,
        scheduledFor: reschedule
            ? new Date(
                  `${reschedule.scheduledDate(slot.scheduledFor.toISOString().slice(0, 10))}T00:00:00Z`
              )
            : slot.scheduledFor,
    }))
    const [wallet, category, rows] = await Promise.all([
        tx.accountWallet.findFirst({
            where: {
                id: input.accountWalletId,
                financialAccountId: input.financialAccountId,
                archivedAt: null,
                wallet: { ownerId, archivedAt: null },
            },
            include: { wallet: true },
        }),
        tx.category.findFirst({
            where: {
                id: input.categoryId,
                financialAccountId: input.financialAccountId,
                type: input.type,
                archivedAt: null,
                OR: [{ parentId: null }, { parent: { archivedAt: null } }],
            },
        }),
        tx.transaction.findMany({
            where: {
                occurrence: {
                    ruleId: rule.id,
                    ...(input.editScope === "FUTURE"
                        ? { scheduledFor: { gte: occurrence.scheduledFor } }
                        : {}),
                },
            },
            include: {
                expenseSpread: true,
                entries: {
                    include: { accountWallet: { include: { wallet: true } } },
                },
                occurrence: true,
            },
        }),
    ])
    if (
        !wallet ||
        !category ||
        !rows.length ||
        rows.some(
            (row) =>
                !["EXPENSE", "INCOME"].includes(row.type) ||
                !availableExpenseIncomeEntries(
                    row.entries,
                    input.financialAccountId,
                    ownerId
                ) ||
                row.entries[0].accountWallet.wallet.currency !==
                    wallet.wallet.currency
        )
    )
        throw new RecurrenceError(
            "Choose active categories and wallets in the original currency. An affected occurrence may be unavailable."
        )
    await lockAllocations(tx, [
        ...rows.flatMap((row) => row.entries.map((e) => e.accountWalletId)),
        ...allocationsOf(input).map((e) => e.accountWalletId),
    ])
    if (allocationsOf(input).length > 1) {
        const wallets = await tx.accountWallet.findMany({
            where: {
                id: { in: allocationsOf(input).map((e) => e.accountWalletId) },
                financialAccountId: input.financialAccountId,
                archivedAt: null,
                wallet: {
                    ownerId,
                    archivedAt: null,
                    currency: wallet.wallet.currency,
                },
            },
            select: { id: true },
        })
        if (wallets.length !== allocationsOf(input).length)
            throw new RecurrenceError(
                "Choose active wallets in the original currency and account."
            )
    }
    const values = (row: (typeof rows)[number]) => ({
        name: row.name,
        type: row.type as TransactionInput["type"],
        status: row.status,
        notes: row.notes,
        date: row.occurredAt.toISOString().slice(0, 10),
        amount: allocationTotal(entryAllocations(row.entries)),
        ...(row.entries.length > 1
            ? { allocations: entryAllocations(row.entries) }
            : {}),
        categoryId: row.entries[0].categoryId!,
        accountWalletId: row.entries[0].accountWalletId,
        spread: row.expenseSpread
            ? {
                  startMonth: row.expenseSpread.startMonth,
                  monthCount: row.expenseSpread.monthCount,
              }
            : null,
    })
    const original = rows.find((row) => row.id === transactionId)
    if (!original) throw new RecurrenceError("This occurrence is unavailable.")
    const changes = transactionSeriesChanges(values(original), input)
    if (
        (rows.some((row) => row.entries.length > 1) ||
            rule.allocations.length > 1) &&
        (changes.amount !== undefined || changes.accountWalletId !== undefined)
    ) {
        changes.allocations = allocationsOf(input)
        delete changes.amount
        delete changes.accountWalletId
    }
    if (
        (changes.categoryId &&
            (rows.some((row) => (changes.type ?? row.type) !== category.type) ||
                (changes.type ?? rule.type) !== category.type)) ||
        (changes.type && !changes.categoryId)
    )
        throw new RecurrenceError(
            "A changed category must match every affected occurrence and the recurring template."
        )
    if (
        changes.spread &&
        (rows.some((row) => (changes.type ?? row.type) !== "EXPENSE") ||
            (changes.type ?? rule.type) !== "EXPENSE")
    )
        throw new RecurrenceError(
            "Expense spreading can only be applied to expense occurrences."
        )
    const ids = rows.map((row) => row.id)
    const changeSpread =
        changes.spread !== undefined || changes.type === "INCOME"
    const spreadTemplate = {
        spreadMonthCount:
            input.type === "EXPENSE"
                ? (input.spread?.monthCount ?? null)
                : null,
        spreadMonthOffset: input.spread
            ? spreadOffset(input.date, input.spread.startMonth)
            : 0,
    }
    const snapshot = (row: (typeof rows)[number]) => ({
        name: row.name,
        type: row.type,
        status: row.status,
        notes: row.notes,
        date: row.occurredAt.toISOString().slice(0, 10),
        amount: signedEntryTotal(row.entries),
        allocations: entryAllocations(row.entries),
        categoryId: row.entries[0].categoryId,
        accountWalletId: row.entries[0].accountWalletId,
        version: row.version,
        spread: row.expenseSpread
            ? {
                  startMonth: row.expenseSpread.startMonth,
                  monthCount: row.expenseSpread.monthCount,
              }
            : null,
    })
    const afterValues = (row: (typeof rows)[number]) => {
        const before = values(row)
        const date = reschedule
            ? reschedule.transactionDate(
                  row.occurrence!.scheduledFor.toISOString().slice(0, 10),
                  before.date,
                  row.id === transactionId
              )
            : before.date
        return applyTransactionSeriesChanges(
            { ...before, date },
            changes,
            input.date
        )
    }
    const resolvedValues = new Map(
        rows.map((row) => [row.id, afterValues(row)])
    )
    const audits = rows.map((row) => {
        const after = resolvedValues.get(row.id)!
        return {
            transactionId: row.id,
            liveTransactionId: row.id,
            actorId: userId,
            action: "UPDATED",
            snapshot: {
                ...sharedAuditContext(
                    ownerId,
                    userId,
                    input.financialAccountId
                ),
                financialAccountId: input.financialAccountId,
                ruleId: targetRuleId,
                ...(split
                    ? { previousRuleId: rule.id, splitAt: selectedSlot }
                    : {}),
                scope: input.editScope!,
                changedFields: [
                    ...Object.keys(changes),
                    ...(reschedule ? ["date"] : []),
                ],
                ...(reschedule
                    ? {
                          startsOnBefore: rule.startsAt
                              .toISOString()
                              .slice(0, 10),
                          startsOnAfter: reschedule.startsOn,
                          scheduledForBefore: row
                              .occurrence!.scheduledFor.toISOString()
                              .slice(0, 10),
                          scheduledForAfter: reschedule.scheduledDate(
                              row
                                  .occurrence!.scheduledFor.toISOString()
                                  .slice(0, 10)
                          ),
                      }
                    : {}),
                ruleBefore: ruleInput(rule),
                ruleAfter: settings,
                currency: wallet.wallet.currency,
                before: snapshot(row),
                after: {
                    ...after,
                    amount: new Prisma.Decimal(after.amount)
                        .mul(after.type === "EXPENSE" ? -1 : 1)
                        .toFixed(2),
                    version: row.version + 1,
                },
            },
        }
    })
    if (split) {
        // Retire generation on the earlier branch; all its existing payments survive.
        await tx.recurrenceRule.update({
            where: { id: rule.id },
            data: {
                stoppedAt: rule.stoppedAt ?? new Date(),
                nextOccurrenceAt: null,
                version: { increment: 1 },
            },
        })
        await tx.recurrenceRule.create({
            data: {
                id: targetRuleId,
                createdById: userId,
                type: rule.type,
                name: rule.name,
                notes: rule.notes,
                sourceId: rule.sourceId,
                destinationId: rule.destinationId,
                amount: rule.amount,
                destinationAmount: rule.destinationAmount,
                categoryId: rule.categoryId,
                allocations: {
                    create: rule.allocations.map(
                        ({ accountWalletId, amount }) => ({
                            accountWalletId,
                            amount,
                        })
                    ),
                },
                frequency: rule.frequency,
                interval: rule.interval,
                timezone: rule.timezone,
                occurrenceStatus: "PENDING",
                startsAt: effectiveRule.startsAt,
                endsAt: rule.endsAt,
                endAfter: rule.endAfter,
                nextIndex: effectiveRule.nextIndex,
                nextOccurrenceAt: null,
                pausedAt: rule.pausedAt,
                stoppedAt: rule.stoppedAt,
                spreadMonthCount: rule.spreadMonthCount,
                spreadMonthOffset: rule.spreadMonthOffset,
            },
        })
    }
    if (reschedule || split) {
        // Recreate the same slot identities atomically to avoid unique-date collisions
        // when a payment moves onto another slot's previous date.
        await tx.recurrenceOccurrence.deleteMany({ where: slotWhere })
        for (let offset = 0; offset < movedSlots.length; offset += 500)
            await tx.recurrenceOccurrence.createMany({
                data: movedSlots.slice(offset, offset + 500),
            })
        const rowsById = new Map(rows.map((row) => [row.id, row]))
        for (let offset = 0; offset < audits.length; offset += 500) {
            const dates = audits.slice(offset, offset + 500).map((audit) => {
                const row = rowsById.get(audit.transactionId)!
                // Date-derived generation keys must be freed when a schedule moves
                // backwards, so future generation can reuse the vacated dates.
                const key = row.idempotencyKey?.startsWith(
                    `recurring:${rule.id}:`
                )
                    ? `recurring:${targetRuleId}:rescheduled:${row.id}`
                    : row.idempotencyKey
                return Prisma.sql`(${audit.transactionId}, ${new Date(`${audit.snapshot.after.date}T00:00:00Z`)}::timestamptz, ${key}::text)`
            })
            await tx.$executeRaw`UPDATE "transaction" AS t SET "occurredAt" = d.date, "idempotencyKey" = d.key
                FROM (VALUES ${Prisma.join(dates)}) AS d(id, date, key) WHERE t.id = d.id`
        }
    }
    await tx.transaction.updateMany({
        where: { id: { in: ids } },
        data: {
            name: changes.name,
            type: changes.type,
            status: changes.status,
            notes: changes.notes,
            version: { increment: 1 },
        },
    })
    if (changes.allocations) {
        await tx.ledgerEntry.deleteMany({
            where: { transactionId: { in: ids } },
        })
        await tx.ledgerEntry.createMany({
            data: rows.flatMap((row) => {
                const after = resolvedValues.get(row.id)!
                return allocationsOf(after).map((e) => ({
                    transactionId: row.id,
                    financialAccountId: input.financialAccountId,
                    accountWalletId: e.accountWalletId,
                    categoryId: after.categoryId,
                    amount: new Prisma.Decimal(e.amount).mul(
                        after.type === "EXPENSE" ? -1 : 1
                    ),
                }))
            }),
        })
    } else if (changes.amount !== undefined || changes.type !== undefined) {
        if (rows.every((row) => row.entries.length === 1)) {
            const groups = new Map<string, string[]>()
            for (const audit of audits) {
                const amount = audit.snapshot.after.amount
                groups.set(amount, [
                    ...(groups.get(amount) ?? []),
                    audit.transactionId,
                ])
            }
            for (const [amount, transactionIds] of groups)
                await tx.ledgerEntry.updateMany({
                    where: { transactionId: { in: transactionIds } },
                    data: {
                        amount,
                        categoryId: changes.categoryId,
                        accountWalletId: changes.accountWalletId,
                    },
                })
        } else {
            // A type-only change keeps each occurrence's own wallet amounts.
            for (const row of rows)
                for (const entry of row.entries)
                    await tx.ledgerEntry.updateMany({
                        where: {
                            transactionId: row.id,
                            accountWalletId: entry.accountWalletId,
                        },
                        data: {
                            amount: entry.amount
                                .abs()
                                .mul(
                                    (changes.type ?? row.type) === "EXPENSE"
                                        ? -1
                                        : 1
                                ),
                            categoryId: changes.categoryId,
                        },
                    })
        }
    } else if (
        changes.categoryId !== undefined ||
        changes.accountWalletId !== undefined
    ) {
        await tx.ledgerEntry.updateMany({
            where: { transactionId: { in: ids } },
            data: {
                categoryId: changes.categoryId,
                accountWalletId: changes.accountWalletId,
            },
        })
    }
    if (changeSpread) {
        await tx.expenseSpread.deleteMany({
            where: { transactionId: { in: ids } },
        })
        const spreads = audits
            .filter((row) => row.snapshot.after.spread)
            .map((row) => ({
                transactionId: row.transactionId,
                ...row.snapshot.after.spread!,
            }))
        if (spreads.length) await tx.expenseSpread.createMany({ data: spreads })
    }
    for (let start = 0; start < audits.length; start += 500)
        await tx.transactionChange.createMany({
            data: audits.slice(start, start + 500),
        })
    await updateRuleSchedule(
        tx,
        effectiveRule,
        settings,
        {
            accountId: input.financialAccountId,
            userId,
            ownerId,
            transactionId,
        },
        {
            ...(reschedule
                ? { startsAt: new Date(`${reschedule.startsOn}T00:00:00Z`) }
                : {}),
            type: changes.type,
            name: changes.name,
            notes: changes.notes,
            ...(changes.allocations
                ? {
                      sourceId: changes.allocations[0].accountWalletId,
                      amount: allocationTotal(changes.allocations),
                      allocations: {
                          deleteMany: {},
                          create: changes.allocations,
                      },
                  }
                : changes.amount !== undefined ||
                    changes.accountWalletId !== undefined
                  ? {
                        sourceId: changes.accountWalletId,
                        amount: changes.amount,
                        allocations: {
                            deleteMany: {},
                            create: [
                                {
                                    accountWalletId:
                                        changes.accountWalletId ??
                                        rule.sourceId,
                                    amount:
                                        changes.amount ??
                                        rule.amount.toFixed(2),
                                },
                            ],
                        },
                    }
                  : {}),
            categoryId: changes.categoryId,
            ...(changeSpread ? spreadTemplate : {}),
        }
    )
}
