import { createHmac, hkdfSync } from "node:crypto"
import { CompactEncrypt, compactDecrypt } from "jose"
import { banks, type BankMode, type exchangeCode } from "./provider.ts"
import type { BankReading } from "./balances.ts"

// Older grants have no readings. A new consent always starts empty.
type Grant = Awaited<ReturnType<typeof exchangeCode>> & {
    readings?: Record<number, BankReading>
}
type Scope = { userId: string; mode: BankMode; institution: string }

// Derive independent keys for each user, application and purpose. No bank
// credentials or full account numbers are included in database lookup fields.
function key(scope: Scope, purpose: string) {
    const secret =
        process.env.BANK_CONNECTION_SECRET ??
        (process.env.VERCEL ? undefined : process.env.BETTER_AUTH_SECRET)
    const app = process.env[banks[scope.mode].prefix + "APP_ID"]
    if (!secret || Buffer.byteLength(secret) < 32 || !app)
        throw new Error("Missing bank storage configuration.")
    // Keep existing Revolut and sandbox ciphertext and links readable after migration.
    const domain =
        scope.mode === "sandbox"
            ? "sandbox"
            : scope.institution === "Revolut"
              ? "revolut"
              : ["live", "GR", scope.institution]
    const context = JSON.stringify([scope.userId, domain, app, purpose])
    return new Uint8Array(
        hkdfSync("sha256", secret, "centscope/banking/v1", context, 32)
    )
}
export function challenge(scope: Scope, login: string, state: string) {
    return createHmac("sha256", key(scope, "consent"))
        .update(JSON.stringify([login, state]))
        .digest("base64url")
}
export function accountKeys(scope: Scope, grant: Grant, revision: string) {
    return grant.accounts.map(({ identity, currency, id }) => {
        const stable =
            identity &&
            currency &&
            grant.accounts.filter(
                (a) => a.identity === identity && a.currency === currency
            ).length === 1
        const parts = stable
            ? ["stable", identity, currency]
            : ["session", revision, id]
        return createHmac("sha256", key(scope, "link"))
            .update(JSON.stringify(parts))
            .digest("base64url")
    })
}
export async function seal(scope: Scope, revision: string, grant: Grant) {
    return new CompactEncrypt(Buffer.from(JSON.stringify(grant)))
        .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
        .encrypt(key(scope, "grant:" + revision))
}
export async function openGrant(
    scope: Scope,
    revision: string,
    sealed: string
) {
    const { plaintext } = await compactDecrypt(
        sealed,
        key(scope, "grant:" + revision),
        {
            keyManagementAlgorithms: ["dir"],
            contentEncryptionAlgorithms: ["A256GCM"],
        }
    )
    return JSON.parse(Buffer.from(plaintext).toString()) as Grant
}
