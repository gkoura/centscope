import type { BankSource, WalletBankSummary, BankReading } from "./balances"

// null means the user can connect. undefined means banking isn't offered here.
export async function loadWalletConnection(
    userId: string,
    walletId: string,
    signal: AbortSignal
): Promise<
    | (WalletBankSummary & { reading: BankReading | null; serverTime: number })
    | null
    | undefined
> {
    const response = await fetch(
        "/api/banking?wallet=" + encodeURIComponent(walletId),
        {
            cache: "no-store",
            headers: { "X-CentScope-User": userId },
            signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
        }
    )
    if ([403, 404].includes(response.status)) return undefined
    if (!response.ok) throw new Error("Cannot load wallet connection.")
    return response.json()
}

export async function loadBankBalances(
    userId: string,
    source: BankSource,
    signal?: AbortSignal
): Promise<BankReading | null> {
    const query = new URLSearchParams({
        account: String(source.account),
        revision: source.revision,
    })
    const timeout = AbortSignal.timeout(25000)
    const response = await fetch(`/api/banking?${query}`, {
        cache: "no-store",
        headers: { "X-CentScope-User": userId },
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    })
    return response.ok ? response.json() : null
}
