import { accessibleAccount } from "@/lib/financial-access"
import { prisma } from "@/lib/prisma"
import { getCurrentSession } from "@/lib/auth/session"
import {
    beginConsent,
    connectionSummaries,
    walletConnection,
    readBankBalances,
    disconnectBank,
    bankMode,
    canUseBank,
} from "@/lib/enable-banking/consent"
import {
    banks,
    bankEndpoint,
    listGreekBanks,
} from "@/lib/enable-banking/provider"
import { backToSettings, bankingRedirect } from "./response"

export async function GET(request: Request) {
    const mode = bankMode(request.headers)
    if (!mode) return new Response(null, { status: 404 })
    const login = await getCurrentSession()
    if (
        !login ||
        !canUseBank(mode, login.user) ||
        request.headers.get("X-CentScope-User") !== login.user.id
    )
        return new Response(null, { status: 403 })
    const headers = { "Cache-Control": "private, no-store" }
    const params = new URL(request.url).searchParams
    const scope = { userId: login.user.id, mode }
    try {
        if (params.has("directory") && mode === "live")
            return Response.json(await listGreekBanks(), { headers })
        if (!params.size || params.has("wallet")) {
            const wallet = params.get("wallet")
            if (
                wallet !== null &&
                (!wallet ||
                    wallet.length > 128 ||
                    !(await prisma.accountWallet.findFirst({
                        where: {
                            id: wallet,
                            archivedAt: null,
                            financialAccount: accessibleAccount(scope.userId),
                            wallet: { archivedAt: null, type: "BANK" },
                        },
                        select: { id: true },
                    })))
            )
                return new Response(null, { status: 404, headers })
            return Response.json(
                wallet
                    ? await walletConnection(scope, wallet)
                    : await connectionSummaries(scope),
                { headers }
            )
        }
        const account = params.get("account")
        const revision = params.get("revision")
        if (
            !account ||
            !revision ||
            !/^\d+$/.test(account) ||
            revision.length !== 36
        )
            return new Response(null, { status: 400, headers })
        const balances = await readBankBalances(scope, {
            account: Number(account),
            revision,
        })
        return balances
            ? Response.json(balances, { headers })
            : new Response(null, { status: 404, headers })
    } catch {
        return new Response(null, { status: 502, headers })
    }
}

export async function POST(request: Request) {
    const mode = bankMode(request.headers)
    if (!mode) return new Response(null, { status: 404 })
    if (request.headers.get("origin") !== bankEndpoint(mode)?.origin)
        return new Response(null, { status: 403 })
    const login = await getCurrentSession()
    if (!login?.user.emailVerified)
        return bankingRedirect(mode, "/auth/sign-in")
    if (!canUseBank(mode, login.user))
        return new Response(null, { status: 403 })
    const action = new URL(request.url).searchParams.get("action")
    if (action !== "connect" && action !== "disconnect")
        return new Response(null, { status: 400 })
    const scope = { userId: login.user.id, mode }
    try {
        const form = await request.formData()
        if (form.get("userId") !== scope.userId)
            return new Response(null, { status: 403 })
        if (action === "disconnect") {
            return backToSettings(
                mode,
                (await disconnectBank(scope, String(form.get("revision"))))
                    ? "disconnected"
                    : "invalid"
            )
        }
        const institution =
            mode === "sandbox" ? banks.sandbox.name : form.get("institution")
        if (
            typeof institution !== "string" ||
            !institution ||
            institution.length > 160
        )
            return backToSettings(mode, "invalid")
        const url = await beginConsent(
            { ...scope, institution },
            login.session.id,
            form.get("days") === "90" ? 90 : 1
        )
        return url
            ? bankingRedirect(mode, url)
            : backToSettings(mode, "invalid")
    } catch {
        return backToSettings(
            mode,
            action === "disconnect" ? "revoke-failed" : "failed"
        )
    }
}
