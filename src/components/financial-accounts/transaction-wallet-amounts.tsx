"use client"

import { Plus, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
    Field,
    FieldError,
    FieldGroup,
    FieldLabel,
} from "@/components/ui/field"
import { MoneyInput } from "./money-input"
import { WalletPicker } from "./wallet-picker"
import { currencySymbol } from "@/lib/currency"
import { formatWalletMoney } from "@/lib/wallet-input"
import {
    allocationTotal,
    type TransactionAllocation,
} from "@/lib/transaction-allocations"

export function walletAmountTotal(rows: TransactionAllocation[]) {
    try {
        return allocationTotal(
            rows.map((e) => ({ ...e, amount: e.amount || "0" }))
        )
    } catch {
        return ""
    }
}

export function TransactionWalletAmounts({
    rows,
    wallets,
    onChange,
    error,
    disabled,
}: {
    rows: TransactionAllocation[]
    wallets: { id: string; name: string; currency: string }[]
    onChange: (rows: TransactionAllocation[]) => void
    error?: string
    disabled?: boolean
}) {
    const split = rows.length > 1
    const currency =
        wallets.find((w) => w.id === rows[0].accountWalletId)?.currency ?? ""
    const total = walletAmountTotal(rows)
    const available = wallets.filter(
        (w) =>
            w.currency === currency &&
            !rows.some((e) => e.accountWalletId === w.id)
    )
    const change = (index: number, patch: Partial<TransactionAllocation>) =>
        onChange(rows.map((e, i) => (i === index ? { ...e, ...patch } : e)))
    return (
        <FieldGroup className="min-w-0 gap-4">
            {split && (
                <input
                    type="hidden"
                    name="allocations"
                    value={JSON.stringify(rows)}
                />
            )}
            {split && <input type="hidden" name="amount" value={total} />}
            {split && (
                <input
                    type="hidden"
                    name="accountWalletId"
                    value={rows[0].accountWalletId}
                />
            )}
            {rows.map((row, index) => {
                const id = split
                    ? `transaction-allocation-${index}`
                    : "transaction"
                const choices = split
                    ? wallets.filter(
                          (w) =>
                              w.currency === currency &&
                              (w.id === row.accountWalletId ||
                                  !rows.some((e) => e.accountWalletId === w.id))
                      )
                    : wallets
                return (
                    <div
                        key={index}
                        className={
                            split
                                ? "flex min-w-0 flex-col gap-3 rounded-xl border p-3"
                                : "flex min-w-0 flex-col gap-4"
                        }
                    >
                        {split && (
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-medium">
                                    Wallet {index + 1}
                                </span>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    aria-label={`Remove wallet ${index + 1}`}
                                    disabled={disabled}
                                    onClick={() => {
                                        onChange(
                                            rows.filter((_, i) => i !== index)
                                        )
                                        requestAnimationFrame(() =>
                                            document
                                                .getElementById(
                                                    rows.length === 2
                                                        ? "transaction-amount"
                                                        : "transaction-allocation-0-amount"
                                                )
                                                ?.focus()
                                        )
                                    }}
                                >
                                    <X />
                                </Button>
                            </div>
                        )}
                        <Field data-invalid={Boolean(error)}>
                            <FieldLabel htmlFor={`${id}-amount`}>
                                Amount ({currencySymbol(currency)})
                            </FieldLabel>
                            <MoneyInput
                                id={`${id}-amount`}
                                name={
                                    split
                                        ? `allocationAmount${index}`
                                        : "amount"
                                }
                                value={row.amount}
                                onValueChange={(amount) =>
                                    change(index, { amount })
                                }
                                required
                                aria-invalid={Boolean(error)}
                                aria-describedby={
                                    error
                                        ? "transaction-wallet-amounts-error"
                                        : undefined
                                }
                            />
                        </Field>
                        <WalletPicker
                            id={`${id}-wallet`}
                            name={
                                split
                                    ? `allocationWallet${index}`
                                    : "accountWalletId"
                            }
                            label={split ? "Pay with / receive in" : "Wallet"}
                            value={row.accountWalletId}
                            wallets={choices}
                            onChange={(accountWalletId) =>
                                change(index, { accountWalletId })
                            }
                            disabled={disabled}
                        />
                    </div>
                )
            })}
            {error && (
                <FieldError id="transaction-wallet-amounts-error">
                    {error}
                </FieldError>
            )}
            {split && (
                <p
                    className="flex flex-wrap justify-between gap-2 text-sm font-medium"
                    role="status"
                    aria-live="polite"
                >
                    <span>Total</span>
                    <span className="wrap-anywhere tabular-nums">
                        {total
                            ? formatWalletMoney(total, currency)
                            : "Check amounts"}
                    </span>
                </p>
            )}
            {available.length > 0 && rows.length < 100 && (
                <Button
                    type="button"
                    variant="outline"
                    disabled={disabled}
                    onClick={() => {
                        onChange([
                            ...rows,
                            { accountWalletId: available[0].id, amount: "" },
                        ])
                        requestAnimationFrame(() =>
                            document
                                .getElementById(
                                    `transaction-allocation-${rows.length}-amount`
                                )
                                ?.focus()
                        )
                    }}
                >
                    <Plus data-icon="inline-start" />
                    Add another wallet
                </Button>
            )}
            {split && (
                <p className="text-xs text-muted-foreground">
                    All wallets share the category, date and status. Enter each
                    wallet’s amount; the total is calculated for you.
                </p>
            )}
        </FieldGroup>
    )
}
