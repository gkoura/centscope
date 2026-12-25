"use client"

import { validSpread, spreadDetails } from "@/lib/expense-spread"
import { formatWalletMoney } from "@/lib/wallet-input"
import { normalizeDecimalInput } from "@/lib/decimal-input"
import { FieldHelp } from "@/components/ui/field-help"
import { MonthPicker } from "@/components/ui/month-picker"
import { SpreadDuration } from "./spread-duration"
import { Field, FieldLabel, FieldError } from "@/components/ui/field"

export type SpreadDraft = {
    enabled: boolean
    startMonth: string
    count: string
}

export function ExpenseSpreadFields({
    value,
    onChange,
    hasSavedSpread,
    amount,
    currency,
    type,
    error,
    seriesScope = false,
}: {
    value: SpreadDraft
    onChange: (value: SpreadDraft) => void
    hasSavedSpread: boolean
    amount: string
    currency: string
    type: string
    error?: string
    seriesScope?: boolean
}) {
    const { enabled, startMonth, count } = value
    const spread = { startMonth, monthCount: Number(count) }
    let preview = ""
    const normalizedAmount = normalizeDecimalInput(amount)
    if (validSpread(spread) && /^\d+(?:\.\d{1,2})?$/.test(normalizedAmount)) {
        const { first, last, endMonth } = spreadDetails(
            normalizedAmount,
            spread
        )
        preview = `${formatWalletMoney(last, currency)}${first === last ? "" : `–${formatWalletMoney(first, currency)}`} / mo · ${spread.startMonth} – ${endMonth}`
    }
    if (type !== "EXPENSE")
        return hasSavedSpread || enabled ? (
            <p className="text-sm text-muted-foreground">
                Saving as income removes expense spreading.
            </p>
        ) : null
    return (
        <div className="@container flex flex-col gap-3">
            <Field>
                <div className="flex items-center gap-1">
                    <FieldLabel
                        htmlFor="spread-enabled"
                        className="min-h-11 flex-1 items-center gap-2"
                    >
                        <input
                            id="spread-enabled"
                            type="checkbox"
                            name="spreadEnabled"
                            checked={enabled}
                            onChange={(event) =>
                                onChange({
                                    ...value,
                                    enabled: event.target.checked,
                                })
                            }
                        />
                        Spread over time
                    </FieldLabel>
                    <FieldHelp label="Spread over time">
                        Distribute this cost in monthly analysis. Your wallet
                        still records the full payment once. Remainder cents go
                        to the earliest months.
                    </FieldHelp>
                </div>
            </Field>
            {enabled && (
                <>
                    <div className="grid grid-cols-2 items-end gap-2 @sm:gap-4">
                        <Field className="min-w-0">
                            <FieldLabel htmlFor="spread-start">
                                Start month
                            </FieldLabel>
                            <MonthPicker
                                compact
                                id="spread-start"
                                label="Spread start"
                                name="spreadStartMonth"
                                value={spread.startMonth}
                                onChange={(startMonth) =>
                                    onChange({ ...value, startMonth })
                                }
                                aria-invalid={Boolean(error)}
                            />
                        </Field>
                        <Field className="min-w-0">
                            <FieldLabel htmlFor="spread-count">
                                Months
                            </FieldLabel>
                            <SpreadDuration
                                id="spread-count"
                                name="spreadMonthCount"
                                count={count}
                                onChange={(count) =>
                                    onChange({ ...value, count })
                                }
                                invalid={Boolean(error)}
                            />
                        </Field>
                    </div>
                    <p
                        className="text-xs text-muted-foreground @xs:text-sm"
                        aria-live="polite"
                    >
                        {preview ||
                            "Enter an amount and schedule to preview the split."}
                    </p>
                    {seriesScope && hasSavedSpread && (
                        <Field>
                            <FieldLabel htmlFor="apply-spread-to-series">
                                <input
                                    id="apply-spread-to-series"
                                    type="checkbox"
                                    name="applySpreadToSeries"
                                />
                                Apply this spread even if its settings are
                                unchanged
                            </FieldLabel>
                            <p className="text-sm text-muted-foreground">
                                Use this to copy an existing spread to the
                                selected occurrences and future payments. Each
                                occurrence gets its own start month.
                            </p>
                        </Field>
                    )}
                </>
            )}
            {error && <FieldError role="alert">{error}</FieldError>}
        </div>
    )
}
