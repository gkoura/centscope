import { NextResponse } from "next/server"
import { bankEndpoint, type BankMode } from "@/lib/enable-banking/provider"
import {
    bankMode,
    canUseBank,
    finishConsent,
} from "@/lib/enable-banking/consent"
import { getCurrentSession } from "@/lib/auth/session"

export function bankingRedirect(
    mode: BankMode | "preview",
    destination: string
) {
    const endpoint = bankEndpoint(mode === "preview" ? "sandbox" : mode)
    if (!endpoint) return new Response(null, { status: 404 })
    const response = NextResponse.redirect(
        new URL(destination, endpoint.origin),
        303
    )
    response.headers.set("Cache-Control", "private, no-store")
    response.headers.set("Referrer-Policy", "no-referrer")
    return response
}

export function backToSettings(mode: BankMode | "preview", result: string) {
    return bankingRedirect(
        mode,
        `/settings/security?bank=${result}#${mode === "sandbox" ? "mock-bank" : "connected-banks"}`
    )
}

export async function handleCallback(request: Request) {
    const mode = bankMode(request.headers)
    const url = new URL(request.url)
    if (
        !mode ||
        mode === "preview" ||
        url.pathname !== bankEndpoint(mode)?.path
    )
        return new Response(null, { status: 404 })
    const login = await getCurrentSession()
    if (!login?.user.emailVerified)
        return bankingRedirect(mode, "/auth/sign-in")
    if (!canUseBank(mode, login.user))
        return new Response(null, { status: 403 })
    try {
        const result = await finishConsent(
            { userId: login.user.id, mode },
            login.session.id,
            url.searchParams
        )
        return backToSettings(mode, result)
    } catch {
        return backToSettings(mode, "exchange-failed")
    }
}
