"use client"

import { useState } from "react"
import Link from "next/link"
import {
    ChevronRight,
    Landmark,
    Link2,
    Pencil,
    Settings2,
    Unlink2,
} from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
    Dialog,
    DialogTrigger,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from "@/components/ui/dialog"
import { updateBankLink } from "@/app/dashboard/accounts/[id]/wallets/check-actions"
import { sameAccount, type BankSource } from "@/lib/enable-banking/balances"
import { loadBankBalances } from "@/lib/enable-banking/client"
import { formatWalletMoney } from "@/lib/wallet-input"
import { useWalletComparison } from "./wallet-difference"
import { useWorkspaceScope } from "./workspace-cache-provider"
import type { CheckWallet } from "./wallet-check-controls"

type Props = { accountId: string; wallet: CheckWallet }

export function WalletBankDialog({
    wallet,
    accountId,
    disabled,
}: Props & { disabled: boolean }) {
    const [open, setOpen] = useState(false)
    const [pending, setPending] = useState(false)
    const bank = useWalletComparison(wallet, true)
    if (bank.connection === false) return null
    const linked = bank.connection && bank.connection.linkRevision
    const label = linked ? "Manage link" : "Link bank"
    return (
        <Dialog
            open={open}
            onOpenChange={(next, event) => {
                if (pending) event.cancel()
                else setOpen(next)
            }}
        >
            <DialogTrigger
                render={<Button variant="outline" size="sm" />}
                disabled={disabled}
                aria-label={label + " for " + wallet.name}
            >
                <Landmark data-icon="inline-start" />
                {label}
            </DialogTrigger>
            <DialogContent
                showCloseButton={!pending}
                className="max-h-[calc(100svh-2rem)] overflow-y-auto"
            >
                <DialogHeader>
                    <DialogTitle className="pr-6 wrap-anywhere">
                        {wallet.name} · {wallet.currency}
                    </DialogTitle>
                    <DialogDescription>
                        Choose the account to compare with this wallet. Only you
                        can see the link.
                    </DialogDescription>
                </DialogHeader>
                <WalletBankOptions
                    bank={bank}
                    accountId={accountId}
                    wallet={wallet}
                    onSaved={() => setOpen(false)}
                    busy={pending}
                    onPending={setPending}
                />
            </DialogContent>
        </Dialog>
    )
}

export function WalletBankOptions({
    wallet,
    accountId,
    bank,
    onSaved,
    busy,
    onPending,
    onManual,
}: Props & {
    bank: ReturnType<typeof useWalletComparison>
    onSaved: () => void
    busy: boolean
    onPending: (pending: boolean) => void
    onManual?: () => void
}) {
    const { userId } = useWorkspaceScope()
    const { id, currency } = wallet
    const { connection, comparison } = bank
    const [error, setError] = useState("")
    const linked = connection && connection.linked
    const choices = connection
        ? connection.accounts.filter(
              (item) =>
                  (!item.currency || item.currency === currency) &&
                  !sameAccount(item, connection.linked)
          )
        : []
    const selected =
        connection &&
        connection.accounts.find((item) => sameAccount(item, connection.linked))
    async function changeLink(source: BankSource | null) {
        if (!connection) return
        const revision = source?.revision ?? connection.linkRevision
        if (!revision) return
        onPending(true)
        setError("")
        try {
            if (source) {
                const amounts = await loadBankBalances(userId, source)
                if (amounts?.available?.currency !== currency) {
                    setError(
                        `No available ${currency} balance. Try another account.`
                    )
                    return
                }
            }
            if (
                !(await updateBankLink(
                    accountId,
                    id,
                    userId,
                    revision,
                    source?.account ?? null
                ))
            ) {
                setError(
                    "Couldn’t update the link. Check your connection in Settings."
                )
                return
            }
            await bank.refetch()
            toast.success(source ? "Bank account linked." : "Wallet unlinked.")
            onSaved()
        } catch {
            setError("Couldn’t update the link. Try again.")
        } finally {
            onPending(false)
        }
    }

    const action =
        "flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-wait disabled:opacity-60"
    return (
        <div className="w-full space-y-2 text-left wrap-anywhere">
            {selected && (
                <div className="rounded-xl bg-muted/70 p-3">
                    <div className="flex items-center gap-2 text-sm font-medium">
                        <Landmark
                            aria-hidden
                            className="size-4 shrink-0 text-muted-foreground"
                        />
                        <span>
                            <span className="sr-only">Linked to </span>
                            {selected.label}
                        </span>
                    </div>
                    {comparison ? (
                        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2">
                            <span className="text-xs text-muted-foreground">
                                Available balance
                            </span>
                            <span className="text-base font-semibold tabular-nums">
                                {formatWalletMoney(comparison.amount, currency)}
                            </span>
                        </div>
                    ) : (
                        <p className="mt-2 text-xs text-muted-foreground">
                            Bank balance unavailable.
                        </p>
                    )}
                </div>
            )}
            {bank.loading && !connection ? (
                <p className="p-2" role="status">
                    Loading accounts…
                </p>
            ) : bank.isError ? (
                <p className="p-2" role="status">
                    Couldn’t load your banks. Check the connection in Settings.
                </p>
            ) : (
                !selected &&
                !choices.length && (
                    <p className="p-2">
                        No connected account in {currency}. Connect a bank in
                        Settings first.
                    </p>
                )
            )}
            {choices.length > 0 && (
                <div>
                    <p className="px-2.5 pt-1 pb-0.5 text-xs font-medium text-muted-foreground">
                        {linked ? "Switch account" : "Link an account"}
                    </p>
                    {choices.map(({ label, revision, account }) => (
                        <button
                            key={revision + ":" + account}
                            type="button"
                            disabled={busy}
                            className={action}
                            onClick={() => changeLink({ account, revision })}
                        >
                            <Link2
                                aria-hidden
                                className="size-4 shrink-0 text-muted-foreground"
                            />
                            <span>
                                <span className="sr-only">
                                    {linked ? "Switch to " : "Link "}
                                </span>
                                {label}
                            </span>
                            <ChevronRight
                                aria-hidden
                                className="ml-auto size-4 shrink-0 text-muted-foreground"
                            />
                        </button>
                    ))}
                </div>
            )}
            <div className="border-t pt-1">
                {onManual && (
                    <button
                        type="button"
                        className={action}
                        disabled={busy}
                        onClick={onManual}
                    >
                        <Pencil
                            aria-hidden
                            className="size-4 text-muted-foreground"
                        />
                        Enter manually
                    </button>
                )}
                {!busy && (
                    <Link
                        className={action}
                        href={
                            connection && connection.mode === "sandbox"
                                ? "/settings/security#mock-bank"
                                : "/settings/security#connected-banks"
                        }
                    >
                        <Settings2
                            aria-hidden
                            className="size-4 text-muted-foreground"
                        />
                        Manage banks
                    </Link>
                )}
                {connection && connection.linkRevision && (
                    <button
                        type="button"
                        disabled={busy}
                        className={
                            action + " text-destructive hover:bg-destructive/10"
                        }
                        onClick={() => changeLink(null)}
                    >
                        <Unlink2 aria-hidden className="size-4" />
                        Unlink wallet
                    </button>
                )}
            </div>
            {busy && (
                <p className="px-2.5 text-sm" role="status">
                    Updating link…
                </p>
            )}
            {error && (
                <p className="px-2.5 text-sm text-destructive" role="alert">
                    {error}
                </p>
            )}
            {selected && (
                <p className="border-t px-2.5 pt-2 pb-1 text-xs text-muted-foreground">
                    Bank balance refreshes every 15 minutes.
                </p>
            )}
        </div>
    )
}
