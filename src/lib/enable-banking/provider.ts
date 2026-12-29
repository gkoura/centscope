import { createPrivateKey } from "node:crypto"
import { readFile } from "node:fs/promises"
import { SignJWT } from "jose"
import { bankBalances } from "./balances.ts"

const host = "api.enablebanking.com"
const directory = "/aspsps?country=GR&service=AIS&psu_type=personal"
export const banks = {
    sandbox: {
        origin: "http://localhost:3000",
        path: "/api/banking/callback",
        prefix: "ENABLE_BANKING_",
        name: "Mock ASPSP",
        consentOrigin: "https://tilisy-sandbox.enablebanking.com",
        environment: "SANDBOX",
    },
    live: {
        origin: "https://localhost:3443",
        path: "/api/banking/revolut/callback",
        prefix: "ENABLE_BANKING_PRODUCTION_",
        // Retain the registered callback URL for every live institution.
        consentOrigin: "https://tilisy.enablebanking.com",
        environment: "PRODUCTION",
    },
} as const
export type BankMode = keyof typeof banks

// Never construct a callback from a request header or a deployment alias.
export function bankEndpoint(mode: BankMode) {
    if (
        !process.env.VERCEL &&
        !process.env.VERCEL_ENV &&
        !process.env.VERCEL_TARGET_ENV
    )
        return banks[mode]
    if (
        mode !== "live" ||
        process.env.VERCEL !== "1" ||
        process.env.VERCEL_ENV !== "production" ||
        (process.env.VERCEL_TARGET_ENV &&
            process.env.VERCEL_TARGET_ENV !== "production") ||
        Buffer.byteLength(process.env.BANK_CONNECTION_SECRET?.trim() ?? "") <
            32 ||
        !process.env.ENABLE_BANKING_PRODUCTION_PRIVATE_KEY?.trim()
    )
        return null
    return {
        ...banks.live,
        origin: "https://my-centscope.com",
        path: "/api/banking/callback",
    }
}

// Only these messages are safe for the CLI. Never log the raw response or key errors.
export class BankingError extends Error {}
export class ConsentEnded extends BankingError {}
class AccountAccessError extends BankingError {}

function setting(name: string) {
    const value = process.env[name]?.trim()
    if (!value) throw new BankingError(`Missing ${name}.`)
    return value
}

async function signingKey(prefix: string) {
    if (process.env.VERCEL) {
        const pem = setting(prefix + "PRIVATE_KEY").replace(/\\n/g, "\n")
        return Buffer.from(pem)
    }
    const path = setting(prefix + "PRIVATE_KEY_PATH")
    return readFile(/* turbopackIgnore: true */ path).catch(() => {
        throw new BankingError(
            `Cannot read ${prefix}PRIVATE_KEY_PATH. Check the path and permissions.`
        )
    })
}

async function applicationToken(id: string, prefix: string) {
    const pem = await signingKey(prefix)
    try {
        const key = createPrivateKey(pem)
        const now = Math.floor(Date.now() / 1000)
        return await new SignJWT({})
            .setProtectedHeader({ alg: "RS256", typ: "JWT", kid: id })
            .setIssuer("enablebanking.com")
            .setAudience(host)
            .setIssuedAt(now)
            .setExpirationTime(now + 300)
            .sign(key)
    } catch {
        throw new BankingError(
            "Cannot sign the request. Check the Enable Banking RSA private key."
        )
    } finally {
        pem.fill(0)
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value)
}

type RequestPath =
    | "/application"
    | typeof directory
    | "/auth"
    | "/sessions"
    | `/sessions/${string}`
    | `/accounts/${string}/balances`

async function request(
    path: RequestPath,
    token: string,
    payload?: object | "DELETE"
) {
    const revoke = payload === "DELETE"
    const body = revoke ? undefined : payload
    const signal = AbortSignal.timeout(10000)
    const response = await fetch(`https://${host}${path}`, {
        method: revoke ? "DELETE" : body ? "POST" : "GET",
        body: body && JSON.stringify(body),
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
            ...(body && { "Content-Type": "application/json" }),
        },
        cache: "no-store",
        redirect: "error",
        signal,
    }).catch(() => {
        throw new BankingError(
            signal.aborted
                ? "Enable Banking timed out."
                : "Cannot reach Enable Banking. Check network access."
        )
    })
    if (revoke && (response.ok || response.status === 404)) return {}
    if (!response.ok) {
        if (path.startsWith("/sessions/") && response.status === 404)
            throw new ConsentEnded("Bank session is no longer available.")
        if (
            path.startsWith("/accounts/") &&
            [400, 401, 403, 404].includes(response.status)
        )
            throw new AccountAccessError(
                "Cannot access the authorized account."
            )
        const hint = [401, 403].includes(response.status)
            ? " Check the application ID, key and system clock."
            : ""
        throw new BankingError(
            `Enable Banking ${path.startsWith("/sessions/") ? "/sessions" : path.startsWith("/accounts/") ? "/balances" : path} returned HTTP ${response.status}.${hint}`
        )
    }
    const data: unknown = await response.json().catch(() => null)
    if (!isRecord(data))
        throw new BankingError("Invalid response from Enable Banking.")
    return data
}

async function application(mode: BankMode) {
    const endpoint = bankEndpoint(mode)
    if (!endpoint)
        throw new BankingError("Banking is disabled for this deployment.")
    const { prefix, environment, origin, path } = endpoint
    const id = setting(prefix + "APP_ID")
    const callback = setting(prefix + "REDIRECT_URL")
    if (callback !== origin + path)
        throw new BankingError("Unexpected callback for this application.")
    if (mode === "live" && id === process.env.ENABLE_BANKING_APP_ID)
        throw new BankingError("A separate production application is required.")
    const token = await applicationToken(id, prefix)
    const app = await request("/application", token)
    if (app.environment !== environment) {
        throw new BankingError(
            `Expected a ${environment} application. Stopping before bank discovery.`
        )
    }
    if (app.kid !== id || app.active !== true) {
        throw new BankingError(
            "Enable Banking did not confirm an active application with the configured ID."
        )
    }
    if (
        !Array.isArray(app.redirect_urls) ||
        !app.redirect_urls.includes(callback)
    ) {
        throw new BankingError(
            `Application authenticated but ${prefix}REDIRECT_URL is not registered exactly.`
        )
    }
    return { token, callback }
}

export async function checkBankingSandbox() {
    const { token } = await application("sandbox")
    const { aspsps } = await request(directory, token)
    if (
        !Array.isArray(aspsps) ||
        !aspsps.every((bank) => isRecord(bank) && typeof bank.name === "string")
    ) {
        throw new BankingError("Invalid sandbox bank directory.")
    }
    return {
        bankCount: aspsps.length,
        mockAvailable: aspsps.some((bank) => bank.name === "Mock ASPSP"),
    }
}

export const consentDuration = 24 * 60 * 60 * 1000

async function personalBanks(token: string) {
    const { aspsps } = await request(directory, token)
    if (!Array.isArray(aspsps))
        throw new BankingError("Invalid bank directory.")
    return aspsps.filter(
        (bank) =>
            isRecord(bank) &&
            bank.country === "GR" &&
            typeof bank.name === "string" &&
            bank.name.trim() &&
            bank.name.length <= 160 &&
            // This local client cannot supply a public PSU IP or other required device headers.
            (!bank.required_psu_headers ||
                (Array.isArray(bank.required_psu_headers) &&
                    !bank.required_psu_headers.length)) &&
            (!Array.isArray(bank.psu_types) ||
                bank.psu_types.includes("personal"))
    )
}

export async function listGreekBanks() {
    const { token } = await application("live")
    const names = (await personalBanks(token)).map(
        (bank) => bank.name as string
    )
    return [...new Set(names)].sort((a, b) => a.localeCompare(b))
}

export async function authorizeBank(
    state: string,
    mode: BankMode,
    days: 1 | 90,
    institution: string
) {
    const { token, callback } = await application(mode)
    const aspsp = { name: institution, country: "GR" }
    let duration = consentDuration
    if (mode === "live" || days === 90) {
        const bank = (await personalBanks(token)).find(
            (bank) => bank.name === institution
        )
        if (!bank)
            throw new BankingError(
                "Bank unavailable for personal accounts in Greece."
            )
        const maximum = bank.maximum_consent_validity
        if (Number.isSafeInteger(maximum) && maximum > 0) {
            duration = Math.min(days * consentDuration, maximum * 1000)
        }
    }
    const requestedUntil = Date.now() + duration
    const { url } = await request("/auth", token, {
        aspsp,
        psu_type: "personal",
        state,
        redirect_url: callback,
        access: {
            valid_until: new Date(requestedUntil).toISOString(),
            balances: true,
            transactions: false,
            transactions_extended_history: false,
        },
    })
    const target =
        typeof url === "string" && URL.canParse(url) ? new URL(url) : null
    if (
        !target ||
        (target.origin !== "https://auth.enablebanking.com" &&
            target.origin !== banks[mode].consentOrigin) ||
        target.username ||
        target.password ||
        target.pathname !== "/ais/start" ||
        !target.searchParams.get("sessionid")
    ) {
        throw new BankingError("Unexpected authorization destination.")
    }
    return { url: target.href, requestedUntil }
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
export async function fetchBankBalances(
    accountId: string,
    mode: BankMode,
    sessionId: string
) {
    if (!uuid.test(accountId)) throw new BankingError("Invalid account ID.")
    const { token } = await application(mode)
    const { balances } = await request(
        `/accounts/${accountId}/balances`,
        token
    ).catch(async (error: unknown) => {
        // A missing account alone doesn't invalidate access to other accounts.
        if (error instanceof AccountAccessError && uuid.test(sessionId)) {
            const session = await request(`/sessions/${sessionId}`, token)
            if (
                ["CLOSED", "REVOKED", "EXPIRED", "INVALID"].includes(
                    String(session.status)
                )
            )
                throw new ConsentEnded("Bank session has ended.")
        }
        throw error
    })
    if (!Array.isArray(balances))
        throw new BankingError("Invalid balance data.")
    return bankBalances(balances)
}

export async function revokeBank(sessionId: string, mode: BankMode) {
    if (!uuid.test(sessionId)) throw new BankingError("Invalid session ID.")
    const { token } = await application(mode)
    await request(`/sessions/${sessionId}`, token, "DELETE")
}

export async function exchangeCode(
    code: string,
    mode: BankMode,
    institution: string
) {
    const { token } = await application(mode)
    const {
        session_id: sessionId,
        accounts,
        aspsp,
        access,
        psu_type,
    } = await request("/sessions", token, { code })
    if (typeof sessionId !== "string" || !uuid.test(sessionId))
        throw new BankingError("Invalid session ID.")
    const expires =
        isRecord(access) && typeof access.valid_until === "string"
            ? Date.parse(access.valid_until)
            : NaN
    if (
        !isRecord(aspsp) ||
        aspsp.name !== institution ||
        aspsp.country !== "GR" ||
        psu_type !== "personal" ||
        !isRecord(access) ||
        access.balances === false ||
        access.transactions === true ||
        (mode === "live" &&
            (access.balances !== true || access.transactions !== false)) ||
        !Number.isFinite(expires) ||
        expires <= Date.now() ||
        !Array.isArray(accounts) ||
        !accounts.length ||
        !accounts.every(
            (account) =>
                isRecord(account) &&
                typeof account.uid === "string" &&
                uuid.test(account.uid)
        )
    ) {
        await request(`/sessions/${sessionId}`, token, "DELETE")
        throw new BankingError("No compatible accounts were authorized.")
    }
    return {
        sessionId,
        expires,
        accounts: accounts.map((account) => ({
            id: account.uid as string,
            currency:
                typeof account.currency === "string" &&
                /^[A-Z]{3}$/.test(account.currency)
                    ? (account.currency as string)
                    : null,
            // Only a bank-provided cross-session identifier can restore a link.
            identity:
                typeof account.identification_hash === "string" &&
                account.identification_hash.trim()
                    ? (account.identification_hash as string)
                    : null,
        })),
        labels: accounts.map((account, index) => {
            const iban = account.account_id?.iban
            const suffix =
                typeof iban === "string" && /^[A-Z0-9]{12,34}$/.test(iban)
                    ? " •••• " + iban.slice(-4)
                    : ""
            const currency =
                typeof account.currency === "string" &&
                /^[A-Z]{3}$/.test(account.currency)
                    ? " · " + account.currency
                    : ""
            return mode === "sandbox"
                ? `Test account ${index + 1}`
                : `${institution} ${index + 1}${suffix}${currency}`
        }),
    }
}
