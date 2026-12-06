"use client"
import { NativeSelect } from "@/components/ui/native-select"
import { FieldHelp, FieldLabelWithHelp } from "@/components/ui/field-help"
import { useState } from "react"
import type { RepeatInput, EditScope } from "@/lib/recurrence-input"
import { nextSlot, firstIndexAfter } from "@/lib/recurrence-input"
import { DatePicker } from "@/components/ui/date-picker"
import { Input } from "@/components/ui/input"
import {
    Field,
    FieldLabel,
    FieldDescription,
    FieldError,
} from "@/components/ui/field"
export type RecurrenceEditing = RepeatInput & {
    ruleId: string
    ruleVersion: number
    scheduledFor: string
    startsOn: string
    totalCount?: number
    futureCount?: number
}
export function RecurrenceFields({
    initial,
    onEnabledChange,
    date,
    error,
    scopeError,
    onScopeChange,
    editScope,
    scopedSchedule = false,
}: {
    scopedSchedule?: boolean
    initial?: RecurrenceEditing | null
    onEnabledChange?: (enabled: boolean) => void
    date: string
    error?: string
    scopeError?: string
    onScopeChange: (scope: EditScope) => void
    editScope?: EditScope | ""
}) {
    const [enabled, setEnabled] = useState(Boolean(initial)),
        [localScope, setScope] = useState<EditScope>("ONLY")
    const scope = editScope ?? localScope
    const [frequency, setFrequency] = useState<RepeatInput["frequency"]>(
            initial?.frequency ?? "MONTHLY"
        ),
        [interval, setInterval] = useState(String(initial?.interval ?? 1)),
        [end, setEnd] = useState(
            initial?.endsOn ? "date" : initial?.endAfter ? "count" : "never"
        )
    const [timezone, setTimezone] = useState(initial?.timezone ?? "UTC"),
        [endsOn, setEndsOn] = useState(initial?.endsOn ?? ""),
        [endAfter, setEndAfter] = useState(String(initial?.endAfter ?? 12))
    const [futureEndAfter, setFutureEndAfter] = useState(() => {
        if (!initial?.endAfter) return "12"
        const index =
            initial.scheduledFor === initial.startsOn
                ? 0
                : firstIndexAfter(
                      initial.startsOn,
                      initial,
                      initial.scheduledFor
                  ) - 1
        return String(Math.max(1, initial.endAfter - index))
    })
    const future = Boolean(scopedSchedule && initial && scope === "FUTURE")
    const locked = Boolean(initial && scope !== "ALL" && scope !== "FUTURE")
    let next: string | null = null
    if (
        !initial &&
        Number.isInteger(Number(interval)) &&
        Number(interval) >= 1 &&
        Number(interval) <= 120
    )
        next = nextSlot(
            date,
            {
                frequency,
                interval: Number(interval),
                timezone,
                occurrenceStatus: "PENDING",
                endsOn: end === "date" ? endsOn : null,
                endAfter: end === "count" ? Number(endAfter) : null,
            },
            1
        )
    return (
        <div className="flex flex-col gap-3">
            {initial && (
                <>
                    <input
                        type="hidden"
                        name="expectedRuleVersion"
                        value={initial.ruleVersion}
                    />
                    {editScope === undefined && (
                        <Field>
                            <FieldLabel htmlFor="edit-scope">
                                Apply changes to
                            </FieldLabel>
                            <NativeSelect
                                id="edit-scope"
                                name="editScope"
                                value={scope}
                                className="w-full [&>select]:h-11"
                                onChange={(event) => {
                                    const value = event.target
                                        .value as EditScope
                                    setScope(value)
                                    onScopeChange(value)
                                }}
                            >
                                <option value="ONLY">
                                    Only this occurrence
                                </option>
                                <option value="FUTURE">
                                    This and future occurrences
                                </option>
                                <option value="ALL">
                                    All occurrences, including past
                                </option>
                            </NativeSelect>
                            <FieldDescription>
                                This and future uses the original scheduled date{" "}
                                {initial.scheduledFor}.{" "}
                                {scopedSchedule
                                    ? "Date and repeat settings follow the selected scope."
                                    : "Series edits preserve payment dates. The ending applies to the whole series."}{" "}
                                Only changed details are applied. Deleted and
                                skipped occurrences stay excluded.
                            </FieldDescription>
                        </Field>
                    )}
                    {editScope === undefined && scope !== "ONLY" && (
                        <Field>
                            <FieldLabel htmlFor="series-confirm">
                                <input
                                    id="series-confirm"
                                    type="checkbox"
                                    name="seriesConfirmed"
                                    value="yes"
                                    required
                                    className="mr-2"
                                />
                                I understand this updates{" "}
                                {scope === "ALL"
                                    ? `${initial.totalCount ?? "all"} existing occurrences, including past payments`
                                    : `${initial.futureCount ?? "the matching"} existing occurrences from this date onward`}
                                , plus future payments.
                            </FieldLabel>
                            <FieldDescription>
                                {scope === "ALL"
                                    ? "Changing amounts, wallets, or Posted/Pending status can change historical balances and reports."
                                    : "Changing Posted/Pending status or amounts can change your balance."}
                            </FieldDescription>
                        </Field>
                    )}
                    {editScope === undefined && scopeError && (
                        <FieldError role="alert">{scopeError}</FieldError>
                    )}
                </>
            )}
            <Field>
                <div className="flex items-center gap-1">
                    <FieldLabel
                        htmlFor="repeat-enabled"
                        className="min-h-11 flex-1"
                    >
                        <input
                            id="repeat-enabled"
                            name="repeatEnabled"
                            type="checkbox"
                            checked={enabled}
                            disabled={Boolean(initial)}
                            onChange={(event) => {
                                setEnabled(event.target.checked)
                                onEnabledChange?.(event.target.checked)
                                if (!initial)
                                    setTimezone(
                                        Intl.DateTimeFormat().resolvedOptions()
                                            .timeZone || "UTC"
                                    )
                            }}
                            className="mr-2"
                        />
                        Repeat
                    </FieldLabel>
                    <FieldHelp label="Repeat">
                        {initial
                            ? scopedSchedule
                                ? "Dates, frequency, interval, timezone and ending follow the series scope. This and future creates a separate continuation and preserves earlier payments. Only this occurrence can still edit the current series ending. Manage pause, skip, or stop from Recurring transactions."
                                : "Edit the ending from any occurrence. Frequency and timezone follow the series scope. Manage pause, skip, or stop from Recurring transactions."
                            : "Create future payments upfront as Pending. They never post automatically. Fixed schedules create all copies; open-ended schedules keep the next 12 months ready. The original transaction uses the date and status you select."}
                    </FieldHelp>
                </div>
            </Field>
            {enabled && (
                <div className="flex flex-col gap-4">
                    {initial && (
                        <>
                            <input
                                type="hidden"
                                name="repeatEndingEnabled"
                                value="on"
                            />
                            <p className="text-sm text-muted-foreground">
                                {initial.scheduledFor === initial.startsOn
                                    ? "First occurrence · "
                                    : ""}
                                Series starts on {initial.startsOn}.
                            </p>
                        </>
                    )}
                    {initial && (scope === "ALL" || scope === "FUTURE") && (
                        <input type="hidden" name="repeatEnabled" value="on" />
                    )}
                    <fieldset
                        disabled={locked}
                        className="flex min-w-0 flex-col gap-4"
                    >
                        <div className="grid gap-4 sm:grid-cols-2">
                            <Field>
                                <FieldLabel htmlFor="repeat-frequency">
                                    Frequency
                                </FieldLabel>
                                <NativeSelect
                                    id="repeat-frequency"
                                    name="repeatFrequency"
                                    value={frequency}
                                    onChange={(event) =>
                                        setFrequency(
                                            event.target
                                                .value as RepeatInput["frequency"]
                                        )
                                    }
                                    className="w-full [&>select]:h-11"
                                >
                                    <option value="DAILY">Daily</option>
                                    <option value="WEEKLY">Weekly</option>
                                    <option value="MONTHLY">Monthly</option>
                                    <option value="YEARLY">Yearly</option>
                                </NativeSelect>
                            </Field>
                            <Field>
                                <FieldLabel htmlFor="repeat-interval">
                                    Every how many periods?
                                </FieldLabel>
                                <Input
                                    id="repeat-interval"
                                    name="repeatInterval"
                                    type="number"
                                    min={1}
                                    max={120}
                                    step={1}
                                    required
                                    value={interval}
                                    onChange={(event) =>
                                        setInterval(event.target.value)
                                    }
                                />
                            </Field>
                        </div>
                        <Field>
                            <FieldLabelWithHelp
                                htmlFor="repeat-timezone"
                                label="Schedule timezone"
                            >
                                Calendar dates are checked in this timezone.
                                Payments have no time of day.
                            </FieldLabelWithHelp>
                            <Input
                                id="repeat-timezone"
                                name="repeatTimezone"
                                value={timezone}
                                maxLength={100}
                                required
                                onChange={(event) =>
                                    setTimezone(event.target.value)
                                }
                            />
                        </Field>
                    </fieldset>
                    <Field>
                        <FieldLabel htmlFor="repeat-end">
                            {future
                                ? "Ending from this occurrence"
                                : initial
                                  ? "Series ending"
                                  : "End"}
                        </FieldLabel>
                        <NativeSelect
                            id="repeat-end"
                            name="repeatEnd"
                            value={end}
                            onChange={(event) => setEnd(event.target.value)}
                            className="w-full [&>select]:h-11"
                        >
                            <option value="never">Never</option>
                            <option value="date">On a date</option>
                            <option value="count">
                                After a number of occurrences
                            </option>
                        </NativeSelect>
                    </Field>
                    {end === "date" && (
                        <Field>
                            <FieldLabel htmlFor="repeat-ends-on">
                                Last eligible date (inclusive)
                            </FieldLabel>
                            <DatePicker
                                id="repeat-ends-on"
                                name="repeatEndsOn"
                                value={endsOn}
                                required
                                min={
                                    future ? date : (initial?.startsOn ?? date)
                                }
                                onChange={setEndsOn}
                            />
                        </Field>
                    )}
                    {end === "count" && (
                        <Field>
                            <FieldLabel htmlFor="repeat-end-after">
                                {future
                                    ? "Occurrences from this payment"
                                    : "Total scheduled occurrences"}
                            </FieldLabel>
                            <Input
                                id="repeat-end-after"
                                name="repeatEndAfter"
                                type="number"
                                min={1}
                                max={10000}
                                step={1}
                                value={future ? futureEndAfter : endAfter}
                                required
                                onChange={(event) =>
                                    future
                                        ? setFutureEndAfter(event.target.value)
                                        : setEndAfter(event.target.value)
                                }
                            />
                            <FieldDescription>
                                {future
                                    ? "Includes this payment and later skipped dates. Earlier payments are excluded."
                                    : "Includes the first payment and skipped dates."}
                            </FieldDescription>
                        </Field>
                    )}
                    <p className="text-sm text-muted-foreground">
                        {initial
                            ? future
                                ? "Changes apply from this occurrence onward. A revised schedule becomes a separate continuation. Pending copies after its ending are removed; Posted payments stay. Earlier payments are unchanged."
                                : scopedSchedule && scope === "ALL"
                                  ? "Date and frequency changes reschedule existing payments and future copies. Pending copies after the ending are removed; Posted payments stay. Extending the ending prepares additional Pending copies."
                                  : scopedSchedule
                                    ? "This date changes only the selected payment. The series ending still applies to the current schedule. Choose This and future or All to change repeat settings."
                                    : "The ending applies to the whole series. Pending copies after the ending are removed; Posted payments stay. Frequency changes affect only ungenerated dates."
                            : next
                              ? `Next pending copy: ${next}.`
                              : "No further payments with this ending."}{" "}
                        Month-end and leap-day schedules clamp to the last valid
                        day without drifting.
                    </p>
                </div>
            )}
            {error && <FieldError role="alert">{error}</FieldError>}
        </div>
    )
}
