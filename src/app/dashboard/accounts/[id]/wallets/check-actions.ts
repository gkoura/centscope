"use server"

import { bankPreview } from "@/lib/enable-banking/preview"
import { requireVerifiedSession } from "@/lib/auth/session"
import { headers } from "next/headers"
import {
    readBankBalances,
    resolveAccount,
    bankMode,
    canUseBank,
} from "@/lib/enable-banking/consent"
import type { BankSource } from "@/lib/enable-banking/balances"
import { accessibleAccount, lockFinancialAccess } from "@/lib/financial-access"
import type { Prisma } from "@/generated/prisma/client"
import { prisma } from "@/lib/prisma"
import { lockAllocations } from "@/lib/transfer-core"
import { parseOpeningBalance } from "@/lib/wallet-input"
import { postedWalletBalances } from "@/lib/wallets"
import { markWorkspaceChanged } from "@/lib/workspace-cache-invalidation"

export async function finishWalletCheck(
    accountId: string,
    accountWalletId: string,
    expectedUserId: string,
    currency: string,
    amount: string,
    source?: BankSource
) {
    const { user } = await requireVerifiedSession()
    if (
        user.id !== expectedUserId ||
        typeof accountId !== "string" ||
        !accountId ||
        accountId.length > 128 ||
        typeof accountWalletId !== "string" ||
        !accountWalletId ||
        accountWalletId.length > 128 ||
        typeof amount !== "string" ||
        parseOpeningBalance(amount) !== amount
    )
        return "unavailable"

    // Recheck the bank before taking ledger locks. Never trust a client snapshot
    // or fall back to manual entry when a connected check cannot be verified.
    const mode = source !== undefined ? bankMode(await headers()) : null
    if (source !== undefined) {
        if (!mode || mode === "preview" || !canUseBank(mode, user))
            return "bank-unavailable"
        const latest = await readBankBalances(
            { userId: user.id, mode },
            source,
            true
        ).catch(() => null)
        if (!latest?.available || latest.available.currency !== currency)
            return "bank-unavailable"
        if (latest.available.amount !== amount) return "bank-changed"
    }

    const result = await prisma.$transaction(async (tx) => {
        const ownerId = await lockFinancialAccess(tx, accountId, user.id)
        const wallet = await tx.accountWallet.findFirst({
            where: {
                id: accountWalletId,
                financialAccountId: accountId,
                archivedAt: null,
                wallet: { ownerId, archivedAt: null },
            },
            select: { wallet: { select: { currency: true, type: true } } },
        })
        if (!wallet || wallet.wallet.currency !== currency) return "unavailable"
        if (source !== undefined && wallet.wallet.type !== "BANK")
            return "unavailable"

        if (
            source &&
            mode &&
            !(await lockConnection(tx, user.id, mode, source.revision))
        )
            return "bank-unavailable"

        // Transfers can originate in another account. Take the same wallet
        // locks as ledger writes before reading the final posted total.
        await lockAllocations(tx, [accountWalletId])
        const totals = await postedWalletBalances(tx, accountId, ownerId, [
            accountWalletId,
        ])
        if ((totals.get(accountWalletId) ?? "0.00") !== amount) return "changed"

        const key = { userId: user.id, accountWalletId }
        const match = { amount, currency, checkedAt: new Date() }
        await tx.walletBalanceCheck.upsert({
            where: { userId_accountWalletId: key },
            update: match,
            create: { ...key, ...match },
        })
        return "saved"
    })
    if (result === "saved") await markWorkspaceChanged()
    return result
}

async function lockConnection(
    tx: Prisma.TransactionClient,
    userId: string,
    mode: string,
    revision: string
) {
    const rows = await tx.$queryRaw<
        { revision: string }[]
    >`SELECT revision FROM bank_connection WHERE "userId"=${userId} AND mode=${mode} AND revision::text=${revision} AND "encryptedData" IS NOT NULL AND "expiresAt">clock_timestamp() FOR SHARE`
    return rows[0]?.revision === revision
}

export async function updateBankLink(
    accountId: string,
    accountWalletId: string,
    expectedUserId: string,
    revision: string,
    account: number | null
) {
    const { user } = await requireVerifiedSession()
    const mode = bankMode(await headers())
    if (
        !mode ||
        !canUseBank(mode, user) ||
        user.id !== expectedUserId ||
        ![accountId, accountWalletId, revision].every(
            (id) => typeof id === "string" && id.length > 0 && id.length <= 128
        ) ||
        (account !== null && (!Number.isSafeInteger(account) || account < 0))
    )
        return false
    if (mode === "preview") {
        const wallet = await prisma.accountWallet.findFirst({
            where: {
                id: accountWalletId,
                financialAccountId: accountId,
                financialAccount: accessibleAccount(user.id),
                archivedAt: null,
                wallet: { type: "BANK", archivedAt: null },
            },
            select: { wallet: { select: { currency: true } } },
        })
        return (
            !!wallet &&
            bankPreview(user.id).link(
                accountWalletId,
                revision,
                account,
                wallet.wallet.currency
            )
        )
    }
    const scope = { userId: user.id, mode }
    const selected =
        account === null
            ? null
            : await resolveAccount(scope, { revision, account })
    if (account !== null && !selected) return false
    const currency =
        selected?.currency ??
        (account === null
            ? null
            : (await readBankBalances(scope, { account, revision }))?.available
                  ?.currency)
    return prisma.$transaction(async (tx) => {
        const ownerId = await lockFinancialAccess(tx, accountId, user.id)
        const wallet = await tx.accountWallet.findFirst({
            where: {
                id: accountWalletId,
                financialAccountId: accountId,
                archivedAt: null,
                wallet: { ownerId, type: "BANK", archivedAt: null },
            },
            select: { wallet: { select: { currency: true } } },
        })
        if (!wallet) return false
        const key = { ...scope, accountWalletId }
        if (!selected) {
            const result = await tx.bankWalletLink.deleteMany({
                where: { ...key, connection: { revision } },
            })
            return result.count === 1
        }
        if (
            currency !== wallet.wallet.currency ||
            !(await lockConnection(tx, user.id, mode, revision))
        )
            return false
        const data = {
            institution: selected.institution,
            accountKey: selected.accountKey,
        }
        await tx.bankWalletLink.upsert({
            where: { userId_mode_accountWalletId: key },
            create: { ...key, ...data },
            update: data,
        })
        return true
    })
}
