"use client"

import {
    Dialog,
    DialogContent,
    DialogTitle,
    DialogDescription,
    DialogTrigger,
} from "@/components/ui/dialog"
import { formatWalletMoney } from "@/lib/wallet-input"
import type { listOwnedAccountWallets } from "@/lib/wallets"

export type CheckWallet = Awaited<
    ReturnType<typeof listOwnedAccountWallets>
>[number]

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
            <DialogTrigger className="flex min-h-8 cursor-pointer flex-wrap items-center gap-x-1 text-left underline-offset-4 opacity-85 hover:underline">
                Last checked <time dateTime={lastCheck.checkedAt}>{time}</time>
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
