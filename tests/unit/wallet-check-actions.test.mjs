import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import test from "node:test"

// Keep the real action and decimal checks. Replace the two remote data sources.
const fixtures =
    "data:text/javascript," +
    encodeURIComponent(`
export const state = {writes:[]}
export const headers = async () => new Headers()
export const requireVerifiedSession = async () => ({user:{id:"user"},session:{id:"login"}})
export const bankMode = () => state.mode ?? "live"
export const accessibleAccount = () => ({})
export const bankPreview = () => ({link: () => true})
export const canUseBank = () => state.bankingEnabled !== false
export const readBankBalances = async scope => scope.userId === "user" ? state.bank : null
export const resolveAccount = async (scope,source) => source.account===0 ? {institution:"Revolut",accountKey:"opaque",currency:state.currency} : null
export const lockFinancialAccess = async () => "owner"
export const lockAllocations = async () => {}
export const markWorkspaceChanged = async () => {}
export const postedWalletBalances = async () => new Map([["wallet",state.posted]])
export const prisma = {
    $transaction: operation => operation({
        $queryRaw:async()=>[{revision:"current"}],
        bankWalletLink:{upsert:async value=>state.link=value,deleteMany:async()=>{state.link=null;return {count:1}}},
        accountWallet: {findFirst:async({where})=>where.wallet.type && where.wallet.type!==state.type?null:({wallet:{type:state.type,currency:"EUR"}})},
        walletBalanceCheck: {upsert:async value=>state.writes.push(value)},
    })
}
`)
registerHooks({
    resolve(specifier, context, next) {
        if (specifier === "@/lib/wallet-input")
            return next(
                new URL("../../src/lib/wallet-input.ts", import.meta.url).href,
                context
            )
        if (specifier.startsWith("@/lib/") || specifier === "next/headers")
            return { url: fixtures, shortCircuit: true }
        return next(specifier, context)
    },
})
const { state } = await import(fixtures)
const { finishWalletCheck, updateBankLink } =
    await import("../../src/app/dashboard/accounts/[id]/wallets/check-actions.ts")

test("a manual-only member can save a private match but cannot use or modify a bank link", async (t) => {
    state.bankingEnabled = false
    t.after(() => {
        delete state.bankingEnabled
        state.writes.length = 0
    })
    state.type = "BANK"
    state.posted = "12.00"
    state.currency = "EUR"
    state.bank = { available: { currency: "EUR", amount: "12.00" } }
    for (const selection of [0, null])
        assert.equal(
            await updateBankLink(
                "account",
                "wallet",
                "user",
                "current",
                selection
            ),
            false
        )
    assert.equal(
        await finishWalletCheck("account", "wallet", "user", "EUR", "12.00", {
            account: 0,
            revision: "current",
        }),
        "bank-unavailable"
    )
    assert.equal(state.writes.length, 0)
    assert.equal(
        await finishWalletCheck("account", "wallet", "user", "EUR", "12.00"),
        "saved"
    )
    assert.equal(state.writes[0].create.userId, "user")
})

test("the saved timestamp requires a fresh same-currency available match against the posted ledger", async () => {
    const source = { account: 0, revision: "current" }
    const finish = (amount) =>
        finishWalletCheck("account", "wallet", "user", "EUR", amount, source)
    state.type = "BANK"
    state.posted = "975.00"
    state.bank = {
        booked: { currency: "EUR", amount: "975.00" },
        available: null,
    }
    assert.equal(await finish("975.00"), "bank-unavailable")
    state.bank.available = { currency: "USD", amount: "975.00" }
    assert.equal(await finish("975.00"), "bank-unavailable")
    state.bank.available = { currency: "EUR", amount: "1000.00" }
    assert.equal(await finish("975.00"), "bank-changed")
    assert.equal(await finish("1000.00"), "changed")
    state.bank.available.amount = "975.00"
    state.bank.booked.amount = "1000.00"
    assert.equal(await finish("975.00"), "saved")
    assert.equal(state.writes.length, 1)
    assert.equal(state.writes[0].create.amount, "975.00")
    state.writes.length = 0
    state.bank.available.amount = "1000.00"
    state.posted = "1000.00"
    state.type = "CASH"
    assert.equal(await finish("1000.00"), "unavailable")
    state.type = "BANK"
    assert.equal(state.writes.length, 0)
    state.bank.booked = null
    assert.equal(await finish("1000.00"), "saved")
    assert.equal(state.writes.length, 1)
    assert.equal(state.writes[0].create.amount, "1000.00")
    assert.equal(state.writes[0].create.userId, "user")
    assert.ok(state.writes[0].create.checkedAt instanceof Date)
})

test("links require the current user, authorized bank wallet, matching currency and current grant", async () => {
    state.currency = "EUR"
    state.type = "BANK"
    const link = (user, rev, index) =>
        updateBankLink("account", "wallet", user, rev, index)
    assert.equal(await link("other", "current", 0), false)
    assert.equal(await link("user", "old", 0), false)
    assert.equal(await link("user", "current", 1), false)
    state.type = "CASH"
    assert.equal(await link("user", "current", 0), false)
    state.type = "BANK"
    state.currency = "USD"
    assert.equal(await link("user", "current", 0), false)
    state.currency = "EUR"
    assert.equal(await link("user", "current", 0), true)
    assert.deepEqual(state.link.create, {
        userId: "user",
        mode: "live",
        institution: "Revolut",
        accountWalletId: "wallet",
        accountKey: "opaque",
    })
    assert.equal(await link("user", "current", null), true)
    assert.equal(state.link, null)
})

test("a sample bank match cannot write a wallet check", async (t) => {
    state.writes.length = 0
    state.mode = "preview"
    t.after(() => {
        delete state.mode
    })
    state.type = "BANK"
    state.posted = "12.00"
    state.bank = { available: { currency: "EUR", amount: "12.00" } }
    assert.equal(
        await finishWalletCheck("account", "wallet", "user", "EUR", "12.00", {
            account: 0,
            revision: "current",
        }),
        "bank-unavailable"
    )
    assert.equal(state.writes.length, 0)
})
