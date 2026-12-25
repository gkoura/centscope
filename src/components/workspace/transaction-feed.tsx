"use client"
import { CategoryIcon } from "@/components/financial-accounts/category-icon"
import { useId, useState, type ReactNode } from "react"
import { useUtcDay } from "@/hooks/use-utc-day"
import Link from "next/link"
import {
    ArrowLeftRight,
    CircleAlert,
    Clock3,
    Wallet,
    Repeat2,
    CalendarRange,
    ChevronRight,
} from "lucide-react"
import type { listOwnedAccountTransactions } from "@/lib/transactions"
import { formatWalletMoney } from "@/lib/wallet-input"
import { spreadDetails } from "@/lib/expense-spread"
import { recurringSchedule } from "@/lib/recurring-summary"
import { TransactionActions } from "@/components/financial-accounts/transaction-actions"
import { TransactionStatusForm } from "@/components/financial-accounts/transaction-status-form"
import { TransferStatusForm } from "@/components/financial-accounts/transfer-status-form"
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from "@/components/ui/dialog"
import { Checkbox } from "@/components/ui/checkbox"
import { Badge } from "@/components/ui/badge"

type Transaction = Awaited<
    ReturnType<typeof listOwnedAccountTransactions>
>["transactions"][number]

const monthFormat = new Intl.DateTimeFormat("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
})
const dateFormat = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
})

function TransactionSchedule({ transaction }: { transaction: Transaction }) {
    const { expenseSpread, occurrence, totalAmount, currency } = transaction
    if (!expenseSpread && !occurrence) return null
    const spread = expenseSpread && spreadDetails(totalAmount, expenseSpread)
    const repeat = occurrence && recurringSchedule(occurrence)
    return (
        <dl className="divide-y rounded-xl border px-3 text-sm">
            {expenseSpread && spread && (
                <div className="py-3">
                    <dt className="flex items-center gap-2 font-medium">
                        <CalendarRange
                            className="size-4 text-muted-foreground"
                            aria-hidden="true"
                        />
                        Spread · {expenseSpread.monthCount} months
                    </dt>
                    <dd className="mt-1 pl-6 wrap-anywhere text-muted-foreground tabular-nums">
                        {monthFormat.format(new Date(expenseSpread.startMonth))}{" "}
                        – {monthFormat.format(new Date(spread.endMonth))}
                        <br />
                        {formatWalletMoney(spread.last, currency)}
                        {spread.first !== spread.last &&
                            `–${formatWalletMoney(spread.first, currency)}`}{" "}
                        per month
                    </dd>
                </div>
            )}
            {occurrence && repeat && (
                <div className="py-3">
                    <dt className="flex items-center gap-2 font-medium">
                        <Repeat2
                            className="size-4 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                        />
                        Repeat · {repeat.cadence}
                        {occurrence.stopped
                            ? " · Stopped"
                            : occurrence.paused
                              ? " · Paused"
                              : ""}
                    </dt>
                    <dd className="mt-1 pl-6 text-muted-foreground">
                        {repeat.endsOn && !occurrence.stopped
                            ? `${dateFormat.format(new Date(occurrence.startsOn))} – ${dateFormat.format(new Date(repeat.endsOn))}`
                            : `From ${dateFormat.format(new Date(occurrence.startsOn))}${occurrence.stopped ? "" : " · No end date"}`}
                        {!!occurrence.endAfter && !occurrence.stopped && (
                            <span className="block">
                                {occurrence.endAfter}{" "}
                                {occurrence.endAfter === 1
                                    ? "occurrence"
                                    : "occurrences"}
                            </span>
                        )}
                    </dd>
                </div>
            )}
        </dl>
    )
}

export function TransactionFeed<T extends Transaction>({
    accountId,
    transactions,
    returnTo,
    selection,
    getAmount,
    amountLabel,
    renderDetails,
}: {
    accountId: string
    transactions: T[]
    returnTo: string
    selection?: { ids: string[]; toggle: (id: string) => void }
    getAmount?: (transaction: T) => string
    amountLabel?: string
    renderDetails?: (transaction: T) => ReactNode
}) {
    const feedId = useId()
    const today = useUtcDay()
    const [selectedId, setSelectedId] = useState<string | null>(null)
    const selected = transactions.find(
        (transaction) => transaction.id === selectedId
    )
    const days = new Map<string, T[]>()
    for (const transaction of transactions) {
        const rows = days.get(transaction.date) ?? []
        rows.push(transaction)
        days.set(transaction.date, rows)
    }
    const dayLabel = (date: string) =>
        new Intl.DateTimeFormat("en", {
            weekday: "long",
            day: "numeric",
            month: "short",
            year: "numeric",
            timeZone: "UTC",
        })
            .format(new Date(`${date}T00:00:00Z`))
            .replace(/, (\d{4})$/, " $1")
    return (
        <>
            <div className="flex flex-col gap-6">
                {[...days].map(([date, rows]) => (
                    <section
                        key={date}
                        className="transaction-day"
                        aria-label={dayLabel(date)}
                    >
                        <div className="mb-2 flex items-center justify-between px-1">
                            <h3 className="text-xs font-medium text-muted-foreground">
                                <time dateTime={date}>{dayLabel(date)}</time>
                            </h3>
                            <span className="text-[10px] text-muted-foreground">
                                {rows.length}{" "}
                                {rows.length === 1 ? "entry" : "entries"}
                            </span>
                        </div>
                        <ul className="overflow-hidden rounded-2xl border bg-card">
                            {rows.map((transaction) => {
                                const pending = transaction.status === "PENDING"
                                const overdue = Boolean(
                                    pending && today && transaction.date < today
                                )
                                const statusLabel = overdue
                                    ? "Pending · Overdue"
                                    : transaction.date === today
                                      ? "Pending · Due today"
                                      : "Pending · Scheduled"
                                return (
                                    <li
                                        key={transaction.id}
                                        className="transaction-entry relative border-b last:border-b-0"
                                    >
                                        <button
                                            type="button"
                                            className="transaction-open-button absolute inset-0 size-full"
                                            onClick={() =>
                                                selection
                                                    ? selection.toggle(
                                                          transaction.id
                                                      )
                                                    : setSelectedId(
                                                          transaction.id
                                                      )
                                            }
                                            disabled={Boolean(
                                                selection &&
                                                (transaction.type ===
                                                    "OPENING_BALANCE" ||
                                                    !transaction.canChangeStatus)
                                            )}
                                            tabIndex={selection ? -1 : 0}
                                            aria-hidden={
                                                selection ? true : undefined
                                            }
                                            aria-label={`View ${transaction.name}, ${transaction.status.toLowerCase()}, ${formatWalletMoney(getAmount?.(transaction) ?? transaction.amount, transaction.currency)}${amountLabel ? `, ${amountLabel}` : ""}`}
                                            aria-describedby={
                                                [
                                                    pending
                                                        ? `${feedId}-status-${transaction.id}`
                                                        : "",
                                                    transaction.occurrence
                                                        ? `${feedId}-recurring-${transaction.id}`
                                                        : "",
                                                    transaction.expenseSpread
                                                        ? `${feedId}-spread-${transaction.id}`
                                                        : "",
                                                ]
                                                    .filter(Boolean)
                                                    .join(" ") || undefined
                                            }
                                        />
                                        <div className="transaction-row pointer-events-none relative">
                                            <span className="relative shrink-0">
                                                {selection ? (
                                                    <span className="pointer-events-auto relative z-10 flex size-9 items-center justify-center">
                                                        <Checkbox
                                                            aria-label={`Select ${transaction.name}`}
                                                            aria-describedby={
                                                                pending
                                                                    ? `${feedId}-status-${transaction.id}`
                                                                    : undefined
                                                            }
                                                            checked={selection.ids.includes(
                                                                transaction.id
                                                            )}
                                                            disabled={
                                                                transaction.type ===
                                                                    "OPENING_BALANCE" ||
                                                                !transaction.canChangeStatus
                                                            }
                                                            onCheckedChange={() =>
                                                                selection.toggle(
                                                                    transaction.id
                                                                )
                                                            }
                                                        />
                                                    </span>
                                                ) : (
                                                    <span
                                                        className="transaction-icon"
                                                        data-flow={
                                                            transaction.type ===
                                                            "INCOME"
                                                                ? "income"
                                                                : transaction.type ===
                                                                    "EXPENSE"
                                                                  ? "expense"
                                                                  : undefined
                                                        }
                                                    >
                                                        {transaction.type ===
                                                            "INCOME" ||
                                                        transaction.type ===
                                                            "EXPENSE" ? (
                                                            <CategoryIcon
                                                                iconKey={
                                                                    transaction.categoryIconKey
                                                                }
                                                                parentIconKey={
                                                                    transaction.parentCategoryIconKey
                                                                }
                                                                className="text-inherit"
                                                            />
                                                        ) : transaction.type ===
                                                          "TRANSFER" ? (
                                                            <ArrowLeftRight
                                                                className="size-4"
                                                                aria-hidden="true"
                                                            />
                                                        ) : (
                                                            <Wallet
                                                                className="size-4"
                                                                aria-hidden="true"
                                                            />
                                                        )}
                                                    </span>
                                                )}
                                                {pending && (
                                                    <span
                                                        className="transaction-status-indicator"
                                                        data-overdue={overdue}
                                                        title={statusLabel}
                                                        aria-hidden="true"
                                                    >
                                                        {overdue ? (
                                                            <CircleAlert />
                                                        ) : (
                                                            <Clock3 />
                                                        )}
                                                    </span>
                                                )}
                                            </span>
                                            {pending && (
                                                <span
                                                    id={`${feedId}-status-${transaction.id}`}
                                                    className="sr-only"
                                                >
                                                    {statusLabel}
                                                </span>
                                            )}
                                            <span className="min-w-0 flex-1 text-left">
                                                <span className="flex min-w-0 items-center gap-1.5">
                                                    <span className="truncate text-sm font-medium">
                                                        {transaction.name}
                                                    </span>
                                                    {transaction.occurrence && (
                                                        <span
                                                            id={`${feedId}-recurring-${transaction.id}`}
                                                            className="shrink-0 text-muted-foreground"
                                                            title="Part of a repeating transaction"
                                                        >
                                                            <Repeat2
                                                                className="size-3.5"
                                                                aria-hidden="true"
                                                            />
                                                            <span className="sr-only">
                                                                Recurring
                                                            </span>
                                                        </span>
                                                    )}
                                                    {transaction.expenseSpread && (
                                                        <span
                                                            id={`${feedId}-spread-${transaction.id}`}
                                                            className="shrink-0 text-muted-foreground"
                                                            title={`Expense allocated across ${transaction.expenseSpread.monthCount} months`}
                                                        >
                                                            <CalendarRange
                                                                className="size-3.5"
                                                                aria-hidden="true"
                                                            />
                                                            <span className="sr-only">
                                                                Spread over{" "}
                                                                {
                                                                    transaction
                                                                        .expenseSpread
                                                                        .monthCount
                                                                }{" "}
                                                                months
                                                            </span>
                                                        </span>
                                                    )}
                                                </span>
                                                <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                                                    {transaction.walletName}
                                                    {transaction.category
                                                        ? ` · ${transaction.category}`
                                                        : transaction.transfer
                                                          ? " · Transfer"
                                                          : " · Opening balance"}
                                                </span>
                                            </span>
                                            <span className="max-w-[45%] min-w-0 shrink-0 text-right">
                                                <span
                                                    data-flow={
                                                        transaction.type ===
                                                        "INCOME"
                                                            ? "income"
                                                            : transaction.type ===
                                                                "EXPENSE"
                                                              ? "expense"
                                                              : undefined
                                                    }
                                                    className="block text-sm font-semibold wrap-break-word tabular-nums"
                                                >
                                                    {transaction.transfer
                                                        ?.direction ===
                                                    "INTERNAL"
                                                        ? "Between wallets"
                                                        : `${transaction.type === "INCOME" ? "+" : ""}${formatWalletMoney(getAmount?.(transaction) ?? transaction.amount, transaction.currency)}`}
                                                </span>
                                                {transaction.isSplit &&
                                                    transaction.amount !==
                                                        transaction.totalAmount && (
                                                        <span className="mt-0.5 block text-[10px] text-muted-foreground">
                                                            {formatWalletMoney(
                                                                transaction.totalAmount,
                                                                transaction.currency
                                                            )}{" "}
                                                            total
                                                        </span>
                                                    )}
                                                {amountLabel && (
                                                    <span className="mt-0.5 block text-[10px] text-muted-foreground">
                                                        {amountLabel}
                                                    </span>
                                                )}
                                            </span>
                                            <ChevronRight
                                                className="size-3 shrink-0 text-muted-foreground"
                                                aria-hidden="true"
                                            />
                                        </div>
                                    </li>
                                )
                            })}
                        </ul>
                    </section>
                ))}
            </div>
            <Dialog
                open={Boolean(selected)}
                onOpenChange={(open) => {
                    if (!open) setSelectedId(null)
                }}
            >
                <DialogContent className="max-h-[85dvh] overflow-y-auto">
                    {selected && (
                        <>
                            <DialogHeader>
                                <DialogTitle className="pr-6 leading-6 wrap-break-word">
                                    {selected.name}
                                </DialogTitle>
                                <DialogDescription>
                                    {dayLabel(selected.date)} ·{" "}
                                    {selected.walletName}
                                </DialogDescription>
                            </DialogHeader>
                            <p
                                data-flow={
                                    selected.type === "INCOME"
                                        ? "income"
                                        : selected.type === "EXPENSE"
                                          ? "expense"
                                          : undefined
                                }
                                className="text-3xl font-semibold tracking-tight wrap-break-word tabular-nums"
                            >
                                {selected.type === "INCOME" ? "+" : ""}
                                {formatWalletMoney(
                                    selected.totalAmount,
                                    selected.currency
                                )}
                            </p>
                            <div className="flex flex-wrap gap-2 empty:hidden">
                                {(selected.type === "INCOME" ||
                                    selected.type === "EXPENSE") && (
                                    <Badge
                                        variant="outline"
                                        data-flow={
                                            selected.type === "INCOME"
                                                ? "income"
                                                : "expense"
                                        }
                                    >
                                        {selected.type === "INCOME"
                                            ? "Income"
                                            : "Expense"}
                                    </Badge>
                                )}
                                {!selected.canChangeStatus && (
                                    <Badge
                                        variant={
                                            selected.status === "POSTED"
                                                ? "secondary"
                                                : "outline"
                                        }
                                    >
                                        {selected.status === "POSTED"
                                            ? "Posted"
                                            : "Pending"}
                                    </Badge>
                                )}
                            </div>
                            {selected.isSplit && (
                                <div className="flex flex-col gap-2 rounded-xl border p-3 text-sm">
                                    <p className="font-medium">
                                        Wallet breakdown
                                    </p>
                                    {selected.walletAllocations.map(
                                        (allocation) => (
                                            <div
                                                key={allocation.accountWalletId}
                                                className="flex justify-between gap-3"
                                            >
                                                <span className="min-w-0 wrap-anywhere">
                                                    {allocation.walletName}
                                                </span>
                                                <span className="shrink-0 tabular-nums">
                                                    {formatWalletMoney(
                                                        allocation.amount,
                                                        allocation.currency
                                                    )}
                                                </span>
                                            </div>
                                        )
                                    )}
                                    {selected.amount !==
                                        selected.totalAmount && (
                                        <p className="text-xs text-muted-foreground">
                                            {formatWalletMoney(
                                                selected.amount,
                                                selected.currency
                                            )}{" "}
                                            in selected wallets
                                        </p>
                                    )}
                                </div>
                            )}
                            {selected.category && (
                                <p className="text-sm text-muted-foreground">
                                    <CategoryIcon
                                        iconKey={selected.categoryIconKey}
                                        parentIconKey={
                                            selected.parentCategoryIconKey
                                        }
                                        className="mr-2 inline-block align-middle"
                                    />
                                    {selected.category}
                                </p>
                            )}
                            {selected.transfer && (
                                <div className="rounded-xl bg-muted p-4 text-sm leading-7">
                                    <p>
                                        From{" "}
                                        {selected.transfer.source.accountName} ·{" "}
                                        {selected.transfer.source.walletName}
                                    </p>
                                    <p>
                                        To{" "}
                                        {
                                            selected.transfer.destination
                                                .accountName
                                        }{" "}
                                        ·{" "}
                                        {
                                            selected.transfer.destination
                                                .walletName
                                        }
                                    </p>
                                    <p className="font-medium">
                                        {selected.transfer.source.available
                                            ? formatWalletMoney(
                                                  selected.transfer.source
                                                      .amount,
                                                  selected.transfer.source
                                                      .currency
                                              )
                                            : "Other account"}{" "}
                                        →{" "}
                                        {selected.transfer.destination.available
                                            ? formatWalletMoney(
                                                  selected.transfer.destination
                                                      .amount,
                                                  selected.transfer.destination
                                                      .currency
                                              )
                                            : "Other account"}
                                    </p>
                                </div>
                            )}
                            <TransactionSchedule transaction={selected} />
                            {selected.notes && (
                                <p className="text-sm leading-7 wrap-break-word whitespace-pre-wrap">
                                    {selected.notes}
                                </p>
                            )}
                            {renderDetails?.(selected)}
                            <div className="mt-2 flex flex-col items-start gap-4 border-t pt-5">
                                {selected.canChangeStatus ? (
                                    <>
                                        {selected.transfer ? (
                                            <TransferStatusForm
                                                key={`${selected.id}:${selected.version}`}
                                                financialAccountId={accountId}
                                                transaction={{
                                                    ...selected,
                                                    transfer: selected.transfer,
                                                }}
                                            />
                                        ) : (
                                            <TransactionStatusForm
                                                key={`${selected.id}:${selected.version}`}
                                                financialAccountId={accountId}
                                                transactionId={selected.id}
                                                name={selected.name}
                                                status={selected.status}
                                                version={selected.version}
                                            />
                                        )}
                                        {[
                                            "EXPENSE",
                                            "INCOME",
                                            "TRANSFER",
                                        ].includes(selected.type) && (
                                            <TransactionActions
                                                key={`actions:${selected.id}:${selected.version}`}
                                                financialAccountId={accountId}
                                                transaction={selected}
                                                returnTo={returnTo}
                                                onEdit={() =>
                                                    setSelectedId(null)
                                                }
                                            />
                                        )}
                                        {selected.type ===
                                            "OPENING_BALANCE" && (
                                            <Link
                                                href={`/dashboard/accounts/${accountId}#wallet-settings`}
                                                className="text-sm text-primary"
                                            >
                                                Edit in wallet settings →
                                            </Link>
                                        )}
                                    </>
                                ) : (
                                    <p className="text-xs text-muted-foreground">
                                        This entry is read-only because one of
                                        its wallets or accounts is no longer
                                        available.
                                    </p>
                                )}
                            </div>
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </>
    )
}
