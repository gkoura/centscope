import assert from "node:assert/strict"
import { generateKeyPairSync } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { jwtVerify } from "jose"
import { registerHooks } from "node:module"
import {
    bankPreview,
    previewBanks,
} from "../../src/lib/enable-banking/preview.ts"
import { openGrant, accountKeys } from "../../src/lib/enable-banking/vault.ts"

// Keep storage external to the consent module so re-importing the module
// simulates a new process. No real database or application secrets are used.
const dbUrl = new URL("./fixtures/bank-store.mjs", import.meta.url).href
registerHooks({
    resolve(specifier, context, next) {
        return next(specifier === "@/lib/prisma" ? dbUrl : specifier, context)
    },
})
const { rows, links } = await import(dbUrl)
const api = await import("../../src/lib/enable-banking/consent.ts")
const { bankMode, canUseBank } = api
const scope = (userId, mode = "sandbox") => ({ userId, mode })
const beginConsent = (user, mode = "sandbox", days = 1) =>
    api.beginConsent(
        {
            ...scope(user, mode),
            institution: mode === "live" ? "Revolut" : "Mock ASPSP",
        },
        "login-" + user,
        days
    )
const finishConsent = (user, params, mode) =>
    api.finishConsent(scope(user, mode), "login-" + user, params)
const connectionSummary = async (user, mode) =>
    (await api.connectionSummaries(scope(user, mode)))[0] ?? null
const readBankBalances = (user, source, mode) =>
    api.readBankBalances(scope(user, mode), source)
const disconnectBank = async (user, mode) =>
    api.disconnectBank(
        scope(user, mode),
        (await connectionSummary(user, mode))?.revision
    )
import {
    bankBalances,
    sameAccount,
} from "../../src/lib/enable-banking/balances.ts"
import { compareWalletBalance } from "../../src/lib/wallet-input.ts"
import {
    checkBankingSandbox,
    listGreekBanks,
    BankingError,
} from "../../src/lib/enable-banking/provider.ts"

const id = "00000000-0000-4000-8000-000000000001"
const callback = "http://localhost:3000/api/banking/callback"
const application = {
    kid: id,
    active: true,
    environment: "SANDBOX",
    redirect_urls: [callback],
}
const liveCallback = "https://localhost:3443/api/banking/revolut/callback"
const liveApplication = {
    ...application,
    kid: "10000000-0000-4000-8000-000000000001",
    environment: "PRODUCTION",
    redirect_urls: [liveCallback],
}
const revolut = { name: "Revolut", country: "GR" }
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
})

function balance(type, amount, currency = "EUR") {
    return {
        balance_type: type,
        balance_amount: { amount, currency },
        reference_date: "2026-12-28",
    }
}
const amounts = ({ available, booked }) => ({ available, booked })
const sample = [balance("ITAV", "975.00"), balance("ITBD", "1000.00")]

test("a €25 card hold reduces the available amount used for wallet checks", () => {
    const { booked, available } = bankBalances(sample)
    assert.equal(booked.type, "ITBD")
    assert.equal(booked.amount, "1000.00")
    assert.equal(available.amount, "975.00")
    assert.equal(
        compareWalletBalance("975.00", available.amount).direction,
        "matched"
    )
    assert.deepEqual(compareWalletBalance("1000.00", available.amount), {
        amount: "975.00",
        difference: "25.00",
        direction: "higher",
    })
})

test("an available-only Revolut response works without a booked balance", () => {
    const { booked, available } = bankBalances([
        {
            balance_type: "ITAV",
            balance_amount: { amount: "100", currency: "EUR" },
        },
    ])
    assert.equal(booked, null)
    assert.deepEqual(available, {
        type: "ITAV",
        date: null,
        amount: "100.00",
        currency: "EUR",
    })
})
test("an invalid or missing current available balance never falls back to another balance", () => {
    const other = [
        balance("ITBD", "100.00"),
        balance("CLBD", "100.00"),
        balance("CLAV", "100.00"),
    ]
    for (const extra of [
        [],
        [balance("ITAV", "")],
        [balance("ITAV", "100.001")],
        [balance("ITAV", "100"), balance("ITAV", "101")],
    ]) {
        assert.equal(bankBalances([...other, ...extra]).available, null)
    }
    assert.equal(bankBalances([balance("ITAV", "0")]).available.amount, "0.00")
})
test("prefer interim booked, then closing booked, never available, opening or expected", () => {
    const closing = balance("CLBD", "950.4")
    assert.equal(bankBalances([closing, ...sample]).booked.amount, "1000.00")
    assert.equal(bankBalances([sample[0], closing]).booked.amount, "950.40")
    for (const type of ["ITAV", "CLAV", "OPBD", "XPCD", "OTHR"]) {
        assert.equal(bankBalances([balance(type, "1000.00")]).booked, null)
    }
})

test("invalid or conflicting booked records never silently become a match", () => {
    const fallback = balance("CLBD", "1000.00")
    for (const bad of [null, 1000, "", "1e3", "1,000", "1000.001", "1 000"]) {
        assert.equal(
            bankBalances([fallback, balance("ITBD", bad)]).booked,
            null
        )
    }
    assert.equal(
        bankBalances([...sample, balance("ITBD", "123.00")]).booked,
        null
    )
    assert.equal(
        bankBalances([balance("ITBD", "-9999999999999999.99")]).booked.amount,
        "-9999999999999999.99"
    )
    assert.equal(bankBalances([balance("ITBD", "0")]).booked.amount, "0.00")
})

async function mockConsent(
    t,
    login,
    overrides = {},
    mode = "sandbox",
    days = 1
) {
    const live = mode === "live"
    const url = live
        ? "https://tilisy.enablebanking.com/ais/start?sessionid=test"
        : "https://tilisy-sandbox.enablebanking.com/ais/start?sessionid=test"
    let authorization
    const requests = []
    const provider = { accountStatus: 200, sessionStatus: "AUTHORIZED" }
    await setup(t, async (endpoint, options) => {
        const path = new URL(endpoint).pathname
        if (path === "/application")
            return Response.json(live ? liveApplication : application)
        if (path === "/aspsps")
            return Response.json({
                aspsps: [{ ...revolut, maximum_consent_validity: 30 * 86400 }],
            })
        requests.push([options.method, path])
        if (path === "/sessions/" + id && options.method === "GET")
            return Response.json({ status: provider.sessionStatus })
        if (path === "/accounts/" + id + "/balances")
            return Response.json(
                { balances: sample },
                { status: provider.accountStatus }
            )
        if (path === "/auth") {
            authorization = JSON.parse(options.body)
            return Response.json({ url })
        }
        if (path === "/sessions")
            return Response.json({
                session_id: id,
                accounts: [{ uid: id }],
                aspsp: authorization.aspsp,
                psu_type: authorization.psu_type,
                access: authorization.access,
                ...overrides,
            })
        return Response.json({ success: true })
    })
    assert.equal(await beginConsent(login, mode, days), url)
    const params = new URLSearchParams({
        state: authorization.state,
        code: "test-code",
    })
    return { authorization, params, requests, provider }
}

test("a missing account only expires the connection when the bank confirms the session ended", async (t) => {
    const user = "missing-account"
    const { params, provider, requests } = await mockConsent(t, user)
    assert.equal(await finishConsent(user, params), "connected")
    const { revision } = await connectionSummary(user)
    const source = { account: 0, revision }
    provider.accountStatus = 404
    await assert.rejects(readBankBalances(user, source), BankingError)
    assert.deepEqual(requests.at(-1), ["GET", "/sessions/" + id])
    assert.equal((await connectionSummary(user)).expired, false)
    provider.accountStatus = 200
    assert.deepEqual(
        amounts(await readBankBalances(user, source)),
        bankBalances(sample)
    )
    const now = Date.now()
    t.mock.method(Date, "now", () => now + 15 * 60_000)
    provider.accountStatus = 403
    provider.sessionStatus = "REVOKED"
    await assert.rejects(readBankBalances(user, source), BankingError)
    assert.equal((await connectionSummary(user)).expired, true)
    assert.equal(await readBankBalances(user, source), null)
})

test("only the consenting user can read a current account revision", async (t) => {
    const { params, requests } = await mockConsent(t, "balances", {
        accounts: [{ uid: id }],
    })
    assert.equal(await finishConsent("balances", params), "connected")
    const { revision } = await connectionSummary("balances")
    const source = { account: 0, revision }
    assert.equal(await readBankBalances("someone-else", source), null)
    assert.equal(
        await readBankBalances("balances", { ...source, revision: "wrong" }),
        null
    )
    assert.equal(
        await readBankBalances("balances", { ...source, account: 1 }),
        null
    )
    assert.deepEqual(
        amounts(await readBankBalances("balances", source)),
        bankBalances(sample)
    )
    await disconnectBank("balances")
    assert.equal(await readBankBalances("balances", source), null)
    assert.deepEqual(
        requests.filter(([method]) => method === "GET"),
        [["GET", "/accounts/" + id + "/balances"]]
    )
})

test("mock consent is balance-only, bound to the initiating sign-in and consumed once", async (t) => {
    const { authorization, params, requests } = await mockConsent(t, "alice")
    assert.equal(authorization.redirect_url, callback)
    assert.deepEqual(authorization.aspsp, { country: "GR", name: "Mock ASPSP" })
    assert.equal(authorization.access.balances, true)
    assert.equal(authorization.access.transactions, false)
    assert.equal(await finishConsent("bob", params), "invalid")
    assert.equal(
        await finishConsent(
            "alice",
            new URLSearchParams({ state: "wrong", code: "bad" })
        ),
        "invalid"
    )
    assert.deepEqual(
        await Promise.all([
            finishConsent("alice", params),
            finishConsent("alice", params),
        ]),
        ["connected", "invalid"]
    )
    const { revision } = await connectionSummary("alice")
    assert.deepEqual(await connectionSummary("alice"), {
        revision,
        expired: false,
        linked: null,
        needsRelink: false,
        currencies: [null],
        mode: "sandbox",
        institution: "Mock ASPSP",
        labels: ["Test account 1"],
        expires: Date.parse(authorization.access.valid_until),
    })
    assert.equal(await connectionSummary("bob"), null)
    assert.equal(await disconnectBank("bob"), false)
    assert.equal(await disconnectBank("alice"), true)
    assert.equal(await connectionSummary("alice"), null)
    assert.deepEqual(requests, [
        ["POST", "/auth"],
        ["POST", "/sessions"],
        ["DELETE", "/sessions/" + id],
    ])
})

test("cancellation consumes the pending state without exchanging a code", async (t) => {
    const { params, requests } = await mockConsent(t, "cancel")
    params.set("error", "access_denied")
    assert.equal(await finishConsent("cancel", params), "cancelled")
    params.delete("error")
    assert.equal(await finishConsent("cancel", params), "invalid")
    assert.deepEqual(requests, [["POST", "/auth"]])
})

test("consent callbacks expire after ten minutes", async (t) => {
    const { params, requests } = await mockConsent(t, "expired")
    const now = Date.now()
    t.mock.method(Date, "now", () => now + 11 * 60 * 1000)
    assert.equal(await finishConsent("expired", params), "invalid")
    assert.deepEqual(requests, [["POST", "/auth"]])
})

test("an unexpected provider session is revoked before storing any connection", async (t) => {
    const { params, requests } = await mockConsent(t, "other-bank", {
        aspsp: { country: "GR", name: "Different Bank" },
    })
    await assert.rejects(finishConsent("other-bank", params), BankingError)
    assert.equal(await connectionSummary("other-bank"), null)
    assert.deepEqual(requests.at(-1), ["DELETE", "/sessions/" + id])
})

test("sandbox refuses the live consent destination", async (t) => {
    await setup(t, async (url) =>
        Response.json(
            url.endsWith("/application")
                ? application
                : {
                      url: "https://tilisy.enablebanking.com/ais/start?sessionid=test",
                  }
        )
    )
    await assert.rejects(
        beginConsent("live-origin-in-sandbox"),
        /Unexpected authorization destination/
    )
})

test("untrusted consent destinations are rejected", async (t) => {
    await setup(t, async (url) =>
        Response.json(
            url.endsWith("/application")
                ? application
                : { url: "https://other.invalid/ais/start?sessionid=abc" }
        )
    )
    await assert.rejects(
        beginConsent("bad-origin"),
        /Unexpected authorization destination/
    )
})

async function setup(t, respond) {
    const dir = await mkdtemp(join(tmpdir(), "centscope-banking-"))
    const path = join(dir, "test.pem")
    const env = {
        NODE_ENV: "test",
        BANK_PREVIEW: "",
        BANK_CONNECTION_SECRET: "synthetic-vault-key-for-disposable-tests",
        ENABLE_BANKING_APP_ID: id,
        ENABLE_BANKING_PRIVATE_KEY_PATH: path,
        ENABLE_BANKING_REDIRECT_URL: callback,
        ENABLE_BANKING_PRODUCTION_APP_ID: liveApplication.kid,
        ENABLE_BANKING_PRODUCTION_PRIVATE_KEY_PATH: path,
        ENABLE_BANKING_PRODUCTION_REDIRECT_URL: liveCallback,
        ENABLE_BANKING_PRODUCTION_OWNER_ID: "owner",
        BETTER_AUTH_URL: "https://localhost:3443",
        VERCEL: "",
        VERCEL_ENV: "",
        VERCEL_TARGET_ENV: "",
        ENABLE_BANKING_PRODUCTION_PRIVATE_KEY: "",
    }
    const previous = { ...process.env }
    t.after(async () => {
        for (const name of Object.keys(env)) {
            if (previous[name] === undefined) delete process.env[name]
            else process.env[name] = previous[name]
        }
        await rm(dir, { recursive: true })
    })
    await writeFile(path, privateKey.export({ type: "pkcs1", format: "pem" }), {
        mode: 0o600,
    })
    Object.assign(process.env, env)
    return t.mock.method(globalThis, "fetch", respond)
}

test("authenticates read-only sandbox requests with a five-minute RS256 token", async (t) => {
    const request = await setup(t, async (url) =>
        Response.json(
            url.endsWith("/application")
                ? application
                : { aspsps: [{ name: "Mock ASPSP" }] }
        )
    )
    assert.deepEqual(await checkBankingSandbox(), {
        bankCount: 1,
        mockAvailable: true,
    })
    const calls = request.mock.calls
    assert.deepEqual(
        calls.map((call) => call.arguments[0]),
        [
            "https://api.enablebanking.com/application",
            "https://api.enablebanking.com/aspsps?country=GR&service=AIS&psu_type=personal",
        ]
    )
    for (const call of calls) {
        const options = call.arguments[1]
        assert.equal(options.method ?? "GET", "GET")
        assert.equal(options.redirect, "error")
        assert.equal(options.cache, "no-store")
        const [type, token] = options.headers.Authorization.split(" ")
        assert.equal(type, "Bearer")
        const { protectedHeader, payload } = await jwtVerify(token, publicKey, {
            algorithms: ["RS256"],
            issuer: "enablebanking.com",
            audience: "api.enablebanking.com",
        })
        assert.equal(protectedHeader.kid, id)
        assert.equal(payload.exp - payload.iat, 300)
    }
})

for (const [label, change] of [
    ["production", { environment: "PRODUCTION" }],
    ["inactive", { active: false }],
    ["wrong key ID", { kid: "different" }],
    ["callback mismatch", { redirect_urls: [callback + "/"] }],
]) {
    test(`stops before bank discovery on ${label}`, async (t) => {
        const request = await setup(t, async () =>
            Response.json({ ...application, ...change })
        )
        await assert.rejects(checkBankingSandbox, BankingError)
        assert.equal(request.mock.callCount(), 1)
    })
}

test("authentication errors omit response bodies and request secrets", async (t) => {
    await setup(
        t,
        async () => new Response("sensitive content", { status: 401 })
    )
    await assert.rejects(checkBankingSandbox, (error) => {
        assert.match(error.message, /HTTP 401/)
        assert.doesNotMatch(error.message, /sensitive|Bearer|test\.pem/)
        return true
    })
})

test("an unreadable key or missing setting fails before any requests", async (t) => {
    const request = await setup(t, async () => Response.json(application))
    process.env.ENABLE_BANKING_PRIVATE_KEY_PATH += ".missing"
    await assert.rejects(
        checkBankingSandbox,
        /Cannot read ENABLE_BANKING_PRIVATE_KEY_PATH/
    )
    delete process.env.ENABLE_BANKING_APP_ID
    await assert.rejects(checkBankingSandbox, /Missing ENABLE_BANKING_APP_ID/)
    assert.equal(request.mock.callCount(), 0)
})

test("only the configured verified banking admin can use either banking environment", async (t) => {
    await setup(t, () => assert.fail("Unexpected bank request"))
    const admin = { id: "owner", emailVerified: true }
    assert.equal(canUseBank(null, admin), false)
    for (const mode of ["live", "sandbox", "preview"]) {
        assert.equal(canUseBank(mode, admin), true)
        assert.equal(canUseBank(mode, { ...admin, id: "other" }), false)
        assert.equal(
            canUseBank(mode, { ...admin, emailVerified: false }),
            false
        )
    }
    delete process.env.ENABLE_BANKING_PRODUCTION_OWNER_ID
    for (const mode of ["live", "sandbox", "preview"])
        assert.equal(canUseBank(mode, admin), false)
})

test("live banking requires the registered local HTTPS origin", async (t) => {
    await setup(t, () => assert.fail("Unexpected bank request"))
    const headers = new Headers({
        host: "localhost:3443",
        "x-forwarded-proto": "https",
    })
    assert.equal(bankMode(headers), "live")
    headers.set("x-forwarded-proto", "http")
    assert.equal(bankMode(headers), null)
    headers.set("x-forwarded-proto", "https")
    headers.set("host", "localhost:3000")
    assert.equal(bankMode(headers), null)
    headers.set("host", "localhost:3443")
    process.env.VERCEL = "1"
    assert.equal(bankMode(headers), null)
    delete process.env.VERCEL
    process.env.ENABLE_BANKING_PRODUCTION_REDIRECT_URL = callback
    assert.equal(bankMode(headers), null)
})

const productionOrigin = "https://my-centscope.com"
const productionCallback = productionOrigin + "/api/banking/callback"
function hostedConfig() {
    Object.assign(process.env, {
        VERCEL: "1",
        VERCEL_ENV: "production",
        VERCEL_TARGET_ENV: "production",
        BETTER_AUTH_URL: productionOrigin,
        ENABLE_BANKING_PRODUCTION_REDIRECT_URL: productionCallback,
        ENABLE_BANKING_PRODUCTION_PRIVATE_KEY: privateKey.export({
            type: "pkcs8",
            format: "pem",
        }),
    })
    delete process.env.ENABLE_BANKING_PRODUCTION_PRIVATE_KEY_PATH
    return new Headers({
        host: "my-centscope.com",
        "x-forwarded-proto": "https",
    })
}

test("Vercel enables only the live canonical HTTPS origin with dedicated secrets", async (t) => {
    await setup(t, () => assert.fail("Unexpected provider call"))
    const headers = hostedConfig()
    assert.equal(bankMode(headers), "live")
    for (const [name, value] of [
        ["VERCEL_ENV", "preview"],
        ["VERCEL_TARGET_ENV", "staging"],
        ["VERCEL", ""],
        ["ENABLE_BANKING_PRODUCTION_REDIRECT_URL", liveCallback],
        ["ENABLE_BANKING_PRODUCTION_REDIRECT_URL", productionCallback + "/"],
        ["ENABLE_BANKING_PRODUCTION_APP_ID", ""],
        ["BETTER_AUTH_URL", "https://preview.vercel.app"],
        ["BANK_CONNECTION_SECRET", "too-short"],
        ["ENABLE_BANKING_PRODUCTION_PRIVATE_KEY", ""],
    ]) {
        const previous = process.env[name]
        process.env[name] = value
        assert.equal(bankMode(headers), null, name)
        process.env[name] = previous
    }
    for (const host of [
        "preview.vercel.app",
        "www.my-centscope.com",
        "localhost:3443",
        "my-centscope.com.example.com",
    ]) {
        headers.set("host", host)
        assert.equal(bankMode(headers), null)
    }
    headers.set("host", "my-centscope.com")
    headers.set("x-forwarded-proto", "http")
    assert.equal(bankMode(headers), null)
    headers.set("host", "localhost:3000")
    process.env.BETTER_AUTH_URL = "http://localhost:3000"
    assert.equal(bankMode(headers), null)
    await assert.rejects(checkBankingSandbox, /disabled/)
})

test("hosted consent uses the PEM secret and the exact registered production callback", async (t) => {
    const app = { ...liveApplication, redirect_urls: [productionCallback] }
    const calls = []
    await setup(t, async (url, options) => {
        const token = options.headers.Authorization.slice(7)
        const { protectedHeader } = await jwtVerify(token, publicKey, {
            algorithms: ["RS256"],
            issuer: "enablebanking.com",
            audience: "api.enablebanking.com",
        })
        assert.equal(protectedHeader.kid, liveApplication.kid)
        const path = new URL(url).pathname
        calls.push(path)
        if (path === "/application") return Response.json(app)
        if (path === "/aspsps") return Response.json({ aspsps: [revolut] })
        assert.equal(path, "/auth")
        const body = JSON.parse(options.body)
        assert.equal(body.redirect_url, productionCallback)
        assert.equal(body.access.transactions, false)
        return Response.json({
            url: "https://tilisy.enablebanking.com/ais/start?sessionid=test",
        })
    })
    hostedConfig()
    await beginConsent("hosted", "live")
    process.env.ENABLE_BANKING_PRODUCTION_PRIVATE_KEY =
        process.env.ENABLE_BANKING_PRODUCTION_PRIVATE_KEY.replaceAll(
            "\n",
            "\\n"
        )
    await beginConsent("escaped", "live")
    app.redirect_urls = [liveCallback]
    await assert.rejects(
        beginConsent("wrong-url", "live"),
        /not registered exactly/
    )
    assert.equal(calls.filter((p) => p === "/auth").length, 2)
    process.env.VERCEL_ENV = "preview"
    await assert.rejects(listGreekBanks, /disabled/)
    assert.equal(calls.length, 7)
})

test("Revolut uses a separate balance-only consent, masks IBANs and revokes the session", async (t) => {
    const login = "revolut-owner"
    const { authorization, params, requests } = await mockConsent(
        t,
        login,
        {
            accounts: [
                {
                    uid: id,
                    currency: "EUR",
                    account_id: { iban: "GR0000000000000000000001234" },
                },
            ],
        },
        "live"
    )
    assert.equal(authorization.redirect_url, liveCallback)
    assert.deepEqual(authorization.aspsp, revolut)
    assert.equal(authorization.psu_type, "personal")
    assert.equal(authorization.access.balances, true)
    assert.equal(authorization.access.transactions, false)
    assert.equal(authorization.access.transactions_extended_history, false)
    assert.equal(await finishConsent(login, params, "sandbox"), "invalid")
    assert.equal(await finishConsent(login, params, "live"), "connected")
    assert.equal(await finishConsent(login, params, "live"), "invalid")
    assert.equal(await connectionSummary(login), null)
    const expires = Date.parse(authorization.access.valid_until)
    const { revision } = await connectionSummary(login, "live")
    assert.deepEqual(await connectionSummary(login, "live"), {
        revision,
        expired: false,
        linked: null,
        needsRelink: false,
        currencies: ["EUR"],
        labels: ["Revolut 1 •••• 1234 · EUR"],
        mode: "live",
        institution: "Revolut",
        expires,
    })
    const source = { account: 0, revision }
    assert.equal(await readBankBalances(login, source, "sandbox"), null)
    assert.deepEqual(
        amounts(await readBankBalances(login, source, "live")),
        bankBalances(sample)
    )
    assert.equal(await disconnectBank(login, "live"), true)
    assert.equal(await readBankBalances(login, source, "live"), null)
    assert.deepEqual(requests, [
        ["POST", "/auth"],
        ["POST", "/sessions"],
        ["GET", "/accounts/" + id + "/balances"],
        ["DELETE", "/sessions/" + id],
    ])
})

for (const [label, app, directory, count] of [
    ["sandbox credentials", application, [revolut], 1],
    [
        "unregistered callback",
        { ...liveApplication, redirect_urls: [callback] },
        [revolut],
        1,
    ],
    ["inactive app", { ...liveApplication, active: false }, [revolut], 1],
    ["wrong country", liveApplication, [{ ...revolut, country: "LT" }], 2],
    ["sandbox redirect", liveApplication, [revolut], 3],
])
    test("Revolut refuses " + label, async (t) => {
        const request = await setup(t, async (url) =>
            Response.json(
                url.endsWith("/application")
                    ? app
                    : url.includes("/aspsps")
                      ? { aspsps: directory }
                      : {
                            url: "https://tilisy-sandbox.enablebanking.com/ais/start?sessionid=test",
                        }
            )
        )
        await assert.rejects(beginConsent(label, "live"), BankingError)
        assert.equal(request.mock.callCount(), count)
    })

for (const [name, overrides] of [
    [
        "unexpected transaction access",
        {
            access: {
                balances: true,
                transactions: true,
                valid_until: new Date(Date.now() + 3600000).toISOString(),
            },
        },
    ],
    [
        "unconfirmed scope",
        {
            access: {
                valid_until: new Date(Date.now() + 3600000).toISOString(),
            },
        },
    ],
    ["wrong institution", { aspsp: { name: "Mock ASPSP", country: "GR" } }],
    ["business account", { psu_type: "business" }],
    ["invalid account", { accounts: [{ uid: "invalid" }] }],
])
    test("Revolut revokes " + name, async (t) => {
        const { params, requests } = await mockConsent(
            t,
            name,
            overrides,
            "live"
        )
        await assert.rejects(finishConsent(name, params, "live"), BankingError)
        assert.equal(await connectionSummary(name, "live"), null)
        assert.deepEqual(requests.at(-1), ["DELETE", "/sessions/" + id])
    })

test("encrypted connections survive a restart and expire without exposing identifiers", async (t) => {
    const user = "persisted"
    const target = { ...scope(user, "live"), institution: "Revolut" }
    const { params, authorization } = await mockConsent(
        t,
        user,
        {
            accounts: [
                {
                    uid: id,
                    currency: "EUR",
                    identification_hash: "unique-provider-id",
                },
            ],
        },
        "live",
        90
    )
    const expires = Date.parse(authorization.access.valid_until)
    assert.ok(Math.abs((expires - Date.now()) / 86400000 - 30) < 0.001)
    assert.equal(
        await api.finishConsent(target, "different-login", params),
        "invalid"
    )
    assert.equal(await finishConsent(user, params, "live"), "connected")
    const restarted =
        await import("../../src/lib/enable-banking/consent.ts?after-restart")
    const result = await restarted
        .connectionSummaries(target)
        .then((rows) => rows[0])
    const row = rows.get(JSON.stringify([user, "live", "Revolut"]))
    assert.doesNotMatch(
        JSON.stringify(row),
        /unique-provider-id|00000000-0000-4000-8000-000000000001|Revolut 1/
    )
    assert.equal(row.pendingHash, null)
    await assert.rejects(
        openGrant(
            { ...target, userId: "other" },
            result.revision,
            row.encryptedData
        )
    )
    await assert.rejects(openGrant(target, "wrong-revision", row.encryptedData))
    const source = { account: 0, revision: result.revision }
    const selected = await restarted.resolveAccount(target, source)
    links.set(JSON.stringify([user, "live", "Revolut"]) + "wallet", selected)
    assert.deepEqual(
        (await restarted.walletConnection(target, "wallet")).linked,
        source
    )
    assert.equal(
        (await restarted.walletConnection(target, "another")).linked,
        null
    )
    assert.equal(
        (await restarted.readBankBalances(target, source)).available.amount,
        "975.00"
    )
    t.mock.method(Date, "now", () => expires + 1)
    assert.equal(
        (await restarted.walletConnection(target, "wallet")).expired,
        true
    )
    assert.equal(
        rows.get(JSON.stringify([user, "live", "Revolut"])).encryptedData,
        null
    )
    assert.equal(await restarted.readBankBalances(target, source), null)
    assert.equal(await restarted.disconnectBank(target, result.revision), true)
})

test("reconnection restores only unique matching provider identities and currencies", async (t) => {
    await setup(t, () => assert.fail("Unexpected bank request"))
    const target = { ...scope("user", "live"), institution: "Revolut" }
    const a = { identity: "alpha", currency: "EUR", id: "x" },
        b = { ...a, identity: "beta", id: "y" }
    const [key] = accountKeys(target, { accounts: [a, b] }, "old")
    const keys = (accounts) => accountKeys(target, { accounts }, "new")
    assert.equal(keys([b, { ...a, id: "z" }])[1], key)
    for (const accounts of [
        [b],
        [{ ...a, currency: "USD" }],
        [a, { ...a, id: "z" }],
        [{ ...a, identity: null }],
    ]) {
        assert.ok(!keys(accounts).includes(key))
    }
    assert.notEqual(
        accountKeys(
            { ...target, userId: "other" },
            { accounts: [a] },
            "old"
        )[0],
        key
    )
})

test("directory and consent exclude unsupported institutions before authorization", async (t) => {
    await setup(t, async (url) => {
        if (url.endsWith("/application")) return Response.json(liveApplication)
        if (url.includes("/aspsps"))
            return Response.json({
                aspsps: [
                    revolut,
                    revolut,
                    {
                        name: "Alpha Bank",
                        country: "GR",
                        psu_types: ["personal"],
                    },
                    {
                        name: "Business",
                        country: "GR",
                        psu_types: ["business"],
                    },
                    {
                        name: "Needs IP",
                        country: "GR",
                        required_psu_headers: ["psu-ip-address"],
                    },
                    { name: "Other", country: "IT" },
                ],
            })
        assert.fail("Unexpected consent request")
    })
    assert.deepEqual(await listGreekBanks(), ["Alpha Bank", "Revolut"])
    for (const institution of ["Business", "Other", "Needs IP", "Unlisted"])
        await assert.rejects(
            api.beginConsent(
                { ...scope("test", "live"), institution },
                "login",
                90
            ),
            /Bank unavailable/
        )
})

test("concurrent Alpha Bank and Revolut flows keep account zero, consent, expiry and links separate", async (t) => {
    const owner = scope("two-banks", "live")
    const states = new Map()
    const alpha = { name: "Alpha Bank", country: "GR" }
    const alphaId = "00000000-0000-4000-8000-000000000022"
    const revoked = []
    await setup(t, async (url, options) => {
        const path = new URL(url).pathname
        if (path === "/application") return Response.json(liveApplication)
        if (path === "/aspsps")
            return Response.json({ aspsps: [alpha, revolut] })
        if (path === "/auth") {
            const body = JSON.parse(options.body)
            states.set(body.aspsp.name, body)
            return Response.json({
                url: "https://tilisy.enablebanking.com/ais/start?sessionid=test",
            })
        }
        if (path === "/sessions") {
            const { code } = JSON.parse(options.body)
            const { aspsp, access, psu_type } = states.get(code)
            const uid = code === alpha.name ? alphaId : id
            return Response.json({
                session_id: uid,
                accounts: [
                    { uid, identification_hash: "same", currency: "EUR" },
                ],
                aspsp,
                access,
                psu_type,
            })
        }
        if (options.method === "DELETE") {
            revoked.push(path)
            return Response.json({})
        }
        if (path.startsWith("/accounts/"))
            return Response.json({
                balances: [
                    balance("ITAV", path.includes(alphaId) ? "56.78" : "12.34"),
                ],
            })
        assert.fail("Unexpected provider call")
    })
    const start = async (institution) => {
        await api.beginConsent({ ...owner, institution }, "login", 1)
        return new URLSearchParams({
            state: states.get(institution).state,
            code: institution,
        })
    }
    const [revolutParams, alphaParams] = await Promise.all([
        start(revolut.name),
        start(alpha.name),
    ])
    for (const params of [alphaParams, revolutParams])
        assert.equal(
            await api.finishConsent(owner, "login", params),
            "connected"
        )
    const wallet = await api.walletConnection(owner, "checking")
    assert.equal(wallet.linked, null)
    const [r, a] = [revolut, alpha].map((bank) =>
        wallet.accounts.find((item) => item.label.startsWith(bank.name))
    )
    assert.equal(r.account, 0)
    assert.equal(a.account, 0)
    assert.equal(sameAccount(r, a), false)
    assert.equal(
        (await api.readBankBalances(owner, r)).available.amount,
        "12.34"
    )
    assert.equal(
        (await api.readBankBalances(owner, a)).available.amount,
        "56.78"
    )
    const key = await api.resolveAccount(owner, r)
    assert.notEqual(
        key.accountKey,
        (await api.resolveAccount(owner, a)).accountKey
    )
    links.set(
        JSON.stringify([owner.userId, owner.mode, revolut.name]) + "checking",
        key
    )
    const linked = async () =>
        (await api.walletConnection(owner, "checking")).linked
    assert.ok(sameAccount(await linked(), r))
    const row = rows.get(JSON.stringify([owner.userId, owner.mode, alpha.name]))
    row.expiresAt = new Date(0)
    assert.equal(await api.readBankBalances(owner, a), null)
    assert.equal(
        (await api.walletConnection(owner, "checking")).accounts.length,
        1
    )
    assert.ok(sameAccount(await linked(), r))
    assert.equal(
        await api.finishConsent(owner, "login", await start(alpha.name)),
        "connected"
    )
    const renewed = (await api.connectionSummaries(owner)).find(
        (c) => c.institution === alpha.name
    )
    assert.equal(await api.disconnectBank(owner, a.revision), false)
    assert.equal(await api.disconnectBank(owner, renewed.revision), true)
    assert.deepEqual(revoked, ["/sessions/" + alphaId])
    assert.ok(sameAccount(await linked(), r))
    assert.equal(
        (await api.readBankBalances(owner, r)).available.amount,
        "12.34"
    )
})

test("the bank preview is restricted to local development and can be turned off", async (t) => {
    await setup(t, () => assert.fail("Unexpected bank request"))
    const headers = new Headers({ host: "localhost:3000" })
    process.env.BETTER_AUTH_URL = "http://localhost:3000"
    process.env.NODE_ENV = "production"
    assert.equal(bankMode(headers), "sandbox")
    assert.throws(() => bankPreview("owner"))
    process.env.NODE_ENV = "development"
    assert.equal(bankMode(headers), "preview")
    process.env.BANK_PREVIEW = "0"
    assert.equal(bankMode(headers), "sandbox")
    delete process.env.BANK_PREVIEW
    delete process.env.ENABLE_BANKING_APP_ID
    assert.equal(bankMode(headers), "preview")
    assert.equal(bankMode(new Headers({ host: "localhost:3001" })), null)
    process.env.VERCEL = "1"
    assert.equal(bankMode(headers), null)
})

test("sample banks have isolated balances and temporary wallet links", async (t) => {
    await setup(t, () => assert.fail("Unexpected bank request"))
    process.env.NODE_ENV = "development"
    const owner = scope("preview-owner", "preview")
    const preview = bankPreview(owner.userId)
    const wallet = () => api.walletConnection(owner, "checking")
    const connections = await api.connectionSummaries(owner)
    assert.equal(connections.length, 2)
    const [first, second, third] = (await wallet()).accounts
    assert.equal(
        (await api.readBankBalances(owner, first)).available.amount,
        "1248.35"
    )
    assert.equal(
        (await api.readBankBalances(owner, second)).available.amount,
        "5000.00"
    )
    assert.equal((await api.readBankBalances(owner, third)).booked, null)
    assert.equal(
        await api.readBankBalances(scope("other", "preview"), first),
        null
    )
    assert.equal(
        preview.link("checking", first.revision, first.account, "USD"),
        false
    )
    assert.equal(
        preview.link("checking", first.revision, first.account, "EUR"),
        true
    )
    assert.ok(sameAccount((await wallet()).linked, first))
    assert.ok(preview.connect(connections[0].institution, 1))
    assert.equal(await api.readBankBalances(owner, first), null)
    assert.ok((await wallet()).linked)
    assert.ok(preview.disconnect((await wallet()).linked.revision))
    assert.equal((await wallet()).linked, null)
    assert.equal((await wallet()).accounts.length, 1)
    assert.ok(preview.connect(previewBanks[2], 90))
    assert.equal((await api.connectionSummaries(owner)).length, 2)
    assert.equal(preview.connect("unknown", 1), false)
})

test("linked balances share a 15-minute encrypted reading across reloads, including mismatches", async (t) => {
    const user = "reading"
    const { params, requests, provider } = await mockConsent(t, user)
    assert.equal(await finishConsent(user, params), "connected")
    const { revision } = await connectionSummary(user)
    const source = { revision, account: 0 }
    let now = Date.now()
    t.mock.method(Date, "now", () => now)
    const calls = () =>
        requests.filter(([, path]) => path.endsWith("/balances")).length
    const [first, concurrent] = await Promise.all([
        readBankBalances(user, source),
        readBankBalances(user, source),
    ])
    assert.equal(calls(), 1)
    assert.deepEqual(first, concurrent)
    assert.equal(first.readAt, now)
    assert.equal(first.validUntil, now + 900000)
    assert.equal(
        compareWalletBalance("925.00", first.available.amount).difference,
        "50.00"
    )
    const row = rows.get(JSON.stringify([user, "sandbox", "Mock ASPSP"]))
    assert.doesNotMatch(JSON.stringify(row), /975\.00|1000\.00|readAt/)
    const restarted =
        await import("../../src/lib/enable-banking/consent.ts?after-reading")
    now += 899999
    const second = await restarted.readBankBalances(scope(user), source)
    assert.deepEqual(second, first)
    assert.equal(
        compareWalletBalance("975.00", second.available.amount).direction,
        "matched"
    )
    assert.equal(calls(), 1)
    now++
    const third = await readBankBalances(user, source)
    assert.equal(third.readAt, now)
    assert.equal(calls(), 2)
    now += 900000
    provider.accountStatus = 502
    await assert.rejects(readBankBalances(user, source), BankingError)
    assert.equal(calls(), 3)
    provider.accountStatus = 200
    assert.equal((await readBankBalances(user, source)).readAt, now)
    assert.equal(calls(), 4)
})

test("simultaneous account reads keep both snapshots, while expiry and renewal discard them", async (t) => {
    const user = "parallel-readings"
    const { params, requests } = await mockConsent(t, user, {
        accounts: [{ uid: id }, { uid: id }],
    })
    await finishConsent(user, params)
    const { revision, expires } = await connectionSummary(user)
    const sources = [0, 1].map((account) => ({ revision, account }))
    const read = () =>
        Promise.all(sources.map((source) => readBankBalances(user, source)))
    let now = expires - 30000
    t.mock.method(Date, "now", () => now)
    const initial = await read()
    assert.equal(initial[0].validUntil, expires)
    now += 1000
    assert.deepEqual(await read(), initial)
    assert.equal(
        requests.filter(([, path]) => path.endsWith("/balances")).length,
        2
    )
    now = expires
    assert.deepEqual(await read(), [null, null])
})

test("sample balances reuse readings until exactly fifteen minutes and reconnect resets them", async (t) => {
    await setup(t, () => assert.fail("Unexpected bank request"))
    process.env.NODE_ENV = "development"
    const owner = scope("timed-preview", "preview")
    let now = Date.now()
    t.mock.method(Date, "now", () => now)
    const [first] = await api.connectionSummaries(owner)
    const source = { revision: first.revision, account: 0 }
    const initial = await api.readBankBalances(owner, source)
    now += 899999
    assert.deepEqual(await api.readBankBalances(owner, source), initial)
    now++
    assert.equal((await api.readBankBalances(owner, source)).readAt, now)
    bankPreview(owner.userId).connect(first.institution, 90)
    assert.equal(await api.readBankBalances(owner, source), null)
})

test("hot reload keeps existing sample links but replaces the old untimed balance reader", async (t) => {
    await setup(t, () => assert.fail("Unexpected bank request"))
    process.env.NODE_ENV = "development"
    const owner = scope("before-hot-reload", "preview")
    const preview = bankPreview(owner.userId)
    const [bank] = preview.summaries()
    const source = { revision: bank.revision, account: 0 }
    assert.ok(preview.link("wallet", source.revision, source.account, "EUR"))
    // Simulate the object retained in the development server before timestamps.
    preview.balances = () => bankBalances(sample)
    const reload =
        await import("../../src/lib/enable-banking/preview.ts?hot-reload")
    const wallet = await api.walletConnection(owner, "wallet")
    assert.deepEqual(wallet.linked, source)
    const reading = await api.readBankBalances(owner, wallet.linked)
    assert.equal(reading.validUntil - reading.readAt, 15 * 60_000)
    assert.equal(reading.available.amount, "1248.35")
    assert.deepEqual(reload.readPreviewBalances(owner.userId, source), reading)
})
