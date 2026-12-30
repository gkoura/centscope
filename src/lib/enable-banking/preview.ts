import { randomUUID } from "node:crypto"
import {
    bankReading,
    freshReading,
    type BankReading,
    type BankSource,
    type BankSummary,
    type BankAmount,
} from "./balances.ts"

// Local UI fixtures only. No provider sessions, database rows or real account IDs.
const directory = [
    {
        name: "Aegean Bank",
        accounts: [
            { suffix: "4821", available: "1248.35", booked: "1296.80" },
            { suffix: "7062", available: "5000.00", booked: "5000.00" },
        ],
    },
    {
        name: "Olive Bank",
        accounts: [{ suffix: "3917", available: "372.64", booked: null }],
    },
    {
        name: "Harbour Bank",
        accounts: [{ suffix: "8154", available: "0.00", booked: "12.00" }],
    },
]
export const previewBanks = directory.map((bank) => bank.name)

type Connection = {
    bank: (typeof directory)[number]
    revision: string
    expires: number
}

function createPreview() {
    const connections = new Map<string, Connection>()
    const links = new Map<string, BankSource>()

    function connect(name: string, days: number) {
        const bank = directory.find((item) => item.name === name)
        if (!bank) return false
        const previous = connections.get(name)
        const revision = randomUUID()
        connections.set(name, {
            bank,
            revision,
            expires: Date.now() + days * 86400000,
        })
        for (const link of links.values()) {
            if (link.revision === previous?.revision) link.revision = revision
        }
        return true
    }
    connect(directory[0].name, 90)
    connect(directory[1].name, 30)

    function accountFor({ revision, account }: BankSource) {
        const current = [...connections.values()].find(
            (item) => item.revision === revision
        )
        if (
            !current ||
            current.expires <= Date.now() ||
            !Number.isSafeInteger(account)
        )
            return null
        return current.bank.accounts[account] ? current : null
    }

    return {
        connect,
        disconnect(revision: string) {
            for (const { bank, revision: current } of connections.values()) {
                if (current !== revision) continue
                for (const [wallet, link] of links) {
                    if (link.revision === revision) links.delete(wallet)
                }
                return connections.delete(bank.name)
            }
            return false
        },
        summaries(wallet?: string): BankSummary[] {
            const link = wallet ? links.get(wallet) : null
            return [...connections.values()].map(
                ({ bank, revision, expires }) => {
                    const expired = expires <= Date.now()
                    const accounts = expired ? [] : bank.accounts
                    return {
                        mode: "preview",
                        institution: bank.name,
                        revision,
                        expires,
                        expired,
                        labels: accounts.map(
                            ({ suffix }, i) =>
                                `${bank.name} ${i + 1} •••• ${suffix} · EUR`
                        ),
                        currencies: accounts.map(() => "EUR"),
                        linked:
                            !expired && link?.revision === revision
                                ? link.account
                                : null,
                        needsRelink: expired && link?.revision === revision,
                    }
                }
            )
        },
        link(
            wallet: string,
            revision: string,
            account: number | null,
            currency: string
        ) {
            if (account === null)
                return (
                    links.get(wallet)?.revision === revision &&
                    links.delete(wallet)
                )
            if (currency !== "EUR" || !accountFor({ revision, account }))
                return false
            links.set(wallet, { revision, account })
            return true
        },
    }
}

// Keep the same fixtures across hot reloads, route handlers and server actions.
type Preview = ReturnType<typeof createPreview>
const dev = globalThis as typeof globalThis & {
    bankPreviews?: Map<string, Preview>
    bankPreviewReadings?: WeakMap<Preview, Map<string, BankReading>>
}
export function bankPreview(userId: string) {
    if (process.env.NODE_ENV !== "development")
        throw new Error("Preview unavailable.")
    const previews = (dev.bankPreviews ??= new Map<string, Preview>())
    const preview = previews.get(userId) ?? createPreview()
    previews.set(userId, preview)
    return preview
}

// The dev server can retain a preview created before the current module was
// loaded. Read its links, but always use the current balance response format.
export function readPreviewBalances(userId: string, source: BankSource) {
    const preview = bankPreview(userId)
    const connections = preview.summaries()
    const connection = connections.find(
        (bank) => bank.revision === source.revision
    )
    if (!connection || connection.expired) return null
    const row = directory.find((bank) => bank.name === connection.institution)
        ?.accounts[source.account]
    if (!row) return null

    const cache = (dev.bankPreviewReadings ??= new WeakMap<
        Preview,
        Map<string, BankReading>
    >())
    const readings = cache.get(preview) ?? new Map<string, BankReading>()
    cache.set(preview, readings)
    const key = source.revision + ":" + source.account
    const cached = readings.get(key)
    if (cached && freshReading(cached, Date.now())) return cached
    for (const [id, value] of readings) {
        if (!freshReading(value, Date.now())) readings.delete(id)
    }
    const amount = (type: BankAmount["type"], value: string): BankAmount => ({
        currency: "EUR",
        amount: value,
        type,
        date: new Date().toISOString().slice(0, 10),
    })
    const reading = bankReading(
        {
            available: amount("ITAV", row.available),
            booked: row.booked ? amount("ITBD", row.booked) : null,
        },
        connection.expires
    )
    readings.set(key, reading)
    return reading
}
