import { ArrowUpRight, ArrowDownLeft, ArrowLeftRight } from "lucide-react"
import { formatWalletMoney } from "@/lib/wallet-input"
import {
    recurringSummaryDescription,
    type RecurringSummaryItem,
} from "@/lib/recurring-summary"

export function RecurringSummary({ rules }: { rules: RecurringSummaryItem[] }) {
    return rules.length ? (
        <ul className="divide-y">
            {rules.map((rule) => {
                const flow =
                    rule.type === "INCOME"
                        ? "income"
                        : rule.type === "EXPENSE"
                          ? "expense"
                          : undefined
                const Icon =
                    rule.type === "INCOME"
                        ? ArrowDownLeft
                        : rule.type === "EXPENSE"
                          ? ArrowUpRight
                          : ArrowLeftRight
                return (
                    <li
                        key={rule.id}
                        className="flex items-center gap-3 px-5 py-4"
                    >
                        <span
                            className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted"
                            aria-hidden="true"
                        >
                            <Icon className="size-4" data-flow={flow} />
                        </span>
                        <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium wrap-break-word">
                                {rule.name}
                            </p>
                            <p className="mt-1 text-xs leading-5 text-muted-foreground">
                                {recurringSummaryDescription(rule)}
                            </p>
                        </div>
                        <p
                            className="max-w-[45%] text-right text-sm font-semibold wrap-anywhere tabular-nums"
                            data-flow={flow}
                        >
                            {rule.type === "INCOME"
                                ? "+"
                                : rule.type === "EXPENSE"
                                  ? "−"
                                  : ""}
                            {formatWalletMoney(rule.amount, rule.currency)}
                        </p>
                    </li>
                )
            })}
        </ul>
    ) : (
        <p className="px-5 py-4 text-sm leading-6 text-muted-foreground">
            No recurring transactions to show. Enable Repeat when adding a
            transaction.
        </p>
    )
}
