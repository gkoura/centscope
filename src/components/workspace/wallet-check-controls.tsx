"use client"

import { useRouter } from "next/navigation"
import { ListChecks } from "lucide-react"
import {
    Dialog,
    DialogContent,
    DialogTitle,
    DialogDescription,
    DialogTrigger,
} from "@/components/ui/dialog"
import { formatWalletMoney } from "@/lib/wallet-input"
import type { listOwnedAccountWallets } from "@/lib/wallets"
import { useWorkspaceScope } from "./workspace-cache-provider"
import { useWalletCheck } from "./wallet-check-provider"

export type CheckWallet = Awaited<
    ReturnType<typeof listOwnedAccountWallets>
>[number]

export function WalletCheckControls({
    accountId,
    wallet,
    periodQuery,
}: {
    accountId: string
    wallet: CheckWallet
    periodQuery: Record<string, string>
}) {
    const { userId } = useWorkspaceScope()
    const { draft, setDraft } = useWalletCheck()
    const router = useRouter()
    const active = draft?.walletId === wallet.id
    function start() {
        if (!active)
            setDraft({
                userId,
                walletId: wallet.id,
                amount: "",
                paused: false,
                autoRead: wallet.type === "BANK",
            })
        const query = new URLSearchParams({ ...periodQuery, wallet: wallet.id })
        router.push(
            `/dashboard/accounts/${accountId}/transactions?${query}#wallet-check`
        )
    }

    return (
        <div className="wallet-check-controls mt-1 flex flex-col items-start text-left text-xs">
            <LastWalletCheck wallet={wallet} />
            <button
                type="button"
                onClick={start}
                className="mt-1 inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-current/30 px-2.5 font-medium hover:bg-current/10"
            >
                <ListChecks className="size-4" aria-hidden="true" />
                {active ? "Resume check" : "Check balance"}
                <span className="sr-only"> for {wallet.name}</span>
            </button>
        </div>
    )
}

export function LastWalletCheck({ wallet }: { wallet: CheckWallet }) {
    const { lastCheck } = wallet
    const time =
        lastCheck &&
        new Date(lastCheck.checkedAt).toLocaleString(undefined, {
            dateStyle: "medium",
            timeStyle: "short",
        })

    return lastCheck ? (
        <Dialog>
            <DialogTrigger className="min-h-8 cursor-pointer text-left underline-offset-4 opacity-85 hover:underline">
                Last checked{" "}
                <time className="block" dateTime={lastCheck.checkedAt}>
                    {time}
                </time>
                <span className="sr-only"> for {wallet.name}</span>
            </DialogTrigger>
            <DialogContent>
                <DialogTitle className="pr-6 wrap-anywhere">
                    {wallet.name}
                </DialogTitle>
                <DialogDescription>
                    Balances matched on {time}.
                </DialogDescription>
                <dl className="grid gap-3">
                    {["Your balance", "App balance"].map((label) => (
                        <div
                            key={label}
                            className="flex flex-wrap justify-between gap-2"
                        >
                            <dt>{label}</dt>
                            <dd className="font-medium tabular-nums">
                                {formatWalletMoney(
                                    lastCheck.amount,
                                    lastCheck.currency
                                )}
                            </dd>
                        </div>
                    ))}
                </dl>
            </DialogContent>
        </Dialog>
    ) : (
        <span className="flex min-h-8 items-center opacity-80">
            Never checked
        </span>
    )
}
