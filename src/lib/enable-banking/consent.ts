import { randomUUID } from "node:crypto"
import {
    banks,
    bankEndpoint,
    type BankMode,
    authorizeBank,
    exchangeCode,
    revokeBank,
    consentDuration,
    ConsentEnded,
    fetchBankBalances,
} from "./provider.ts"
import { prisma } from "@/lib/prisma"
import { accountKeys, challenge, openGrant, seal } from "./vault.ts"
import type { BankSource, BankSummary, WalletBankSummary } from "./balances.ts"

// The host and server configuration choose the provider. A browser cannot
// select live credentials through a form field, callback or query string.
export function bankMode(headers: Pick<Headers, "get">): BankMode | null {
    for (const mode of ["sandbox", "live"] as const) {
        const endpoint = bankEndpoint(mode)
        if (!endpoint) continue
        const { origin, path, prefix } = endpoint
        if (
            process.env.BETTER_AUTH_URL?.replace(/\/$/, "") === origin &&
            headers.get("host") === new URL(origin).host &&
            (mode === "sandbox" ||
                headers.get("x-forwarded-proto") === "https") &&
            process.env[prefix + "REDIRECT_URL"] === origin + path &&
            process.env[prefix + "APP_ID"] &&
            (process.env.VERCEL || process.env[prefix + "PRIVATE_KEY_PATH"])
        )
            return mode
    }
    return null
}

export function canUseBank(
    mode: BankMode | null,
    user: { id: string; emailVerified: boolean }
) {
    // The banking admin is independent of ownership of any shared workspace.
    return (
        !!mode &&
        user.emailVerified &&
        !!user.id &&
        process.env.ENABLE_BANKING_PRODUCTION_OWNER_ID === user.id
    )
}

export type BankScope = { userId: string; mode: BankMode }
const clearPending = { pendingHash: null, pendingUntil: null }

type BankTarget = BankScope & { institution: string }

function getRow(scope: BankTarget) {
    return prisma.bankConnection.findUnique({
        where: { userId_mode_institution: scope },
    })
}

async function byRevision(scope: BankScope, revision: string) {
    if (
        typeof revision !== "string" ||
        !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(revision)
    )
        return null
    const row = await prisma.bankConnection.findUnique({
        where: {
            userId_mode_revision: {
                userId: scope.userId,
                mode: scope.mode,
                revision,
            },
        },
    })
    if (!row) return null
    return load({ ...scope, institution: row.institution }, row)
}

async function load(
    scope: BankTarget,
    row: Awaited<ReturnType<typeof getRow>>
) {
    if (!row?.expiresAt) return null
    const { revision, encryptedData, expiresAt } = row
    const expires = expiresAt.getTime()
    if (!encryptedData || expires <= Date.now()) {
        if (encryptedData) await invalidate(scope, revision)
        return { scope, revision, expires, grant: null, keys: [] as string[] }
    }
    const grant = await openGrant(scope, revision, encryptedData)
    if (grant.expires !== expires) throw new Error("Bank expiry mismatch.")
    return {
        scope,
        revision,
        expires,
        grant,
        keys: accountKeys(scope, grant, revision),
    }
}
async function invalidate(scope: BankTarget, revision: string) {
    await prisma.bankConnection.updateMany({
        where: { ...scope, revision },
        data: { encryptedData: null },
    })
}
export async function connectionSummaries(
    scope: BankScope,
    walletId?: string
): Promise<BankSummary[]> {
    const rows = await prisma.bankConnection.findMany({
        where: {
            userId: scope.userId,
            mode: scope.mode,
            expiresAt: { not: null },
        },
        orderBy: { institution: "asc" },
        include: {
            links: walletId
                ? {
                      where: { accountWalletId: walletId },
                      select: { accountKey: true },
                  }
                : false,
        },
    })
    return Promise.all(
        rows.map(async (row) => {
            const { institution } = row
            const current = await load({ ...scope, institution }, row)
            if (!current) throw new Error("Missing bank connection.")
            const { grant, revision, expires, keys } = current
            const link = walletId ? row.links?.[0] : null
            const account = link ? keys.indexOf(link.accountKey) : -1
            return {
                institution,
                revision,
                expires,
                expired: !grant,
                mode: scope.mode,
                labels: grant?.labels ?? [],
                currencies: grant?.accounts.map((a) => a.currency) ?? [],
                linked: account < 0 ? null : account,
                needsRelink: !!link && account < 0,
            }
        })
    )
}

// Keep account indexes local to their own grant, even when two banks both
// return account zero or one grant expires during a wallet check.
export async function walletConnection(
    scope: BankScope,
    walletId: string
): Promise<WalletBankSummary | null> {
    const connections = await connectionSummaries(scope, walletId)
    if (!connections.length) return null
    const link = connections.find((c) => c.linked !== null || c.needsRelink)
    return {
        mode: scope.mode,
        expired: connections.every((c) => c.expired),
        accounts: connections.flatMap((c) =>
            c.labels.map((label, account) => ({
                account,
                revision: c.revision,
                label,
                currency: c.currencies[account],
            }))
        ),
        linked:
            link && link.linked !== null
                ? { account: link.linked, revision: link.revision }
                : null,
        linkRevision: link?.revision ?? null,
    }
}

export async function readBankBalances(scope: BankScope, source: BankSource) {
    if (!Number.isSafeInteger(source?.account) || source.account < 0)
        return null
    const current = await byRevision(scope, source.revision)
    if (!current?.grant || current.revision !== source.revision) return null
    const account = current.grant.accounts[source.account]
    if (!account) return null
    try {
        const balances = await fetchBankBalances(
            account.id,
            scope.mode,
            current.grant.sessionId
        )
        // Do not deliver a late response from a disconnected or renewed grant.
        const latest = await getRow(current.scope)
        return latest?.encryptedData &&
            latest.revision === source.revision &&
            current.expires > Date.now()
            ? balances
            : null
    } catch (error) {
        if (error instanceof ConsentEnded)
            await invalidate(current.scope, source.revision)
        throw error
    }
}

export async function beginConsent(
    scope: BankTarget,
    login: string,
    days: 1 | 90
) {
    if (scope.mode === "sandbox" && scope.institution !== banks.sandbox.name)
        throw new Error("Invalid sandbox bank.")
    const state = randomUUID()
    const { url, requestedUntil } = await authorizeBank(
        state,
        scope.mode,
        days,
        scope.institution
    )
    const pendingHash =
        requestedUntil +
        "." +
        challenge(scope, login, requestedUntil + ":" + state)
    const pending = {
        pendingHash,
        pendingUntil: new Date(Date.now() + 10 * 60_000),
    }
    await prisma.bankConnection.upsert({
        where: { userId_mode_institution: scope },
        create: { ...scope, revision: randomUUID(), ...pending },
        update: pending,
    })
    return url
}

export async function finishConsent(
    owner: BankScope,
    login: string,
    params: URLSearchParams
) {
    const state = params.get("state")
    if (!state || state.length > 128 || params.getAll("state").length !== 1)
        return "invalid"
    // The shared callback carries only opaque state. Match it against the
    // initiating login and institution, including simultaneous bank flows.
    const pending = await prisma.bankConnection.findMany({
        where: {
            userId: owner.userId,
            mode: owner.mode,
            pendingUntil: { gt: new Date(Date.now()) },
        },
    })
    const row = pending.find((candidate) => {
        const deadline = Number(candidate.pendingHash?.split(".")[0])
        const target = { ...owner, institution: candidate.institution }
        return (
            Number.isSafeInteger(deadline) &&
            deadline > Date.now() &&
            candidate.pendingHash ===
                deadline +
                    "." +
                    challenge(target, login, deadline + ":" + state)
        )
    })
    if (!row || !row.pendingHash) return "invalid"
    const scope = { ...owner, institution: row.institution }
    const pendingHash = row.pendingHash
    const requestedUntil = Number(pendingHash.split(".")[0])
    // A single atomic claim binds this callback to the initiating login, even
    // across server restarts or two simultaneous callbacks.
    const expected = { ...scope, revision: row.revision }
    const claimed = await prisma.bankConnection.updateMany({
        where: {
            ...expected,
            pendingHash,
            pendingUntil: { gt: new Date(Date.now()) },
        },
        data: clearPending,
    })
    if (!claimed.count) return "invalid"
    if (params.has("error")) return "cancelled"
    const code = params.get("code")
    if (!code || code.length > 4096 || params.getAll("code").length !== 1)
        return "invalid"
    const prior = row.encryptedData
        ? await openGrant(scope, row.revision, row.encryptedData)
        : null
    const grant = await exchangeCode(code, scope.mode, scope.institution)
    const revision = randomUUID()
    let saved = false
    try {
        grant.expires = Math.min(
            grant.expires,
            requestedUntil,
            Date.now() + 90 * consentDuration
        )
        const encryptedData = await seal(scope, revision, grant)
        const result = await prisma.bankConnection.updateMany({
            where: { ...expected, pendingHash: null },
            data: {
                revision,
                encryptedData,
                expiresAt: new Date(grant.expires),
            },
        })
        saved = result.count === 1
        if (!saved) return "invalid"
    } finally {
        if (!saved && prior?.sessionId !== grant.sessionId)
            await revokeBank(grant.sessionId, scope.mode)
    }
    if (
        prior &&
        prior.expires > Date.now() &&
        prior.sessionId !== grant.sessionId
    ) {
        try {
            await revokeBank(prior.sessionId, scope.mode)
        } catch {
            return "prior-revoke-failed"
        }
    }
    return "connected"
}

export async function disconnectBank(scope: BankScope, revision: string) {
    const current = await byRevision(scope, revision)
    if (!current || current.revision !== revision) return false
    if (current.grant) await revokeBank(current.grant.sessionId, scope.mode)
    const result = await prisma.bankConnection.deleteMany({
        where: { ...scope, revision },
    })
    return result.count === 1
}

export async function resolveAccount(scope: BankScope, source: BankSource) {
    const current = await byRevision(scope, source.revision)
    if (
        !current?.grant ||
        current.revision !== source.revision ||
        !Number.isSafeInteger(source.account)
    )
        return null
    const account = current.grant.accounts[source.account]
    if (!account) return null
    return {
        institution: current.scope.institution,
        accountKey: current.keys[source.account],
        currency: account.currency,
    }
}
