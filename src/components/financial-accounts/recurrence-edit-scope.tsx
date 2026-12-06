"use client"

import type { EditScope } from "@/lib/recurrence-input"
import type { RecurrenceEditing } from "./recurrence-fields"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import {
    Field,
    FieldSet,
    FieldLegend,
    FieldLabel,
    FieldDescription,
    FieldError,
} from "@/components/ui/field"

export function RecurrenceEditScope({
    initial,
    value,
    onChange,
    error,
}: {
    initial: RecurrenceEditing
    value: EditScope | ""
    onChange: (scope: EditScope) => void
    error?: string
}) {
    const series = value === "ALL" || value === "FUTURE"
    return (
        <FieldSet data-invalid={Boolean(error)}>
            <FieldLegend variant="label" id="edit-scope-label">
                Apply changes to
            </FieldLegend>
            <FieldDescription id="edit-scope-description">
                Choose which recurring transactions to update. Only the details
                you change will be applied, including dates and spread settings.
                This and future keeps earlier payments unchanged.
            </FieldDescription>
            <RadioGroup
                name="editScope"
                value={value}
                onValueChange={(next) => onChange(next as EditScope)}
                required
                aria-labelledby="edit-scope-label"
                aria-describedby={
                    error
                        ? "edit-scope-description edit-scope-error"
                        : "edit-scope-description"
                }
                aria-invalid={Boolean(error)}
            >
                {(
                    [
                        ["ONLY", "Only this occurrence"],
                        ["FUTURE", "This and future occurrences"],
                        ["ALL", "All occurrences, including past"],
                    ] as const
                ).map(([scope, label]) => (
                    <Field key={scope} orientation="horizontal">
                        <RadioGroupItem id={`scope-${scope}`} value={scope} />
                        <FieldLabel
                            htmlFor={`scope-${scope}`}
                            className="py-3.5"
                        >
                            {label}
                        </FieldLabel>
                    </Field>
                ))}
            </RadioGroup>
            {series && (
                <Field key={value}>
                    <FieldLabel htmlFor="series-confirm">
                        <input
                            id="series-confirm"
                            type="checkbox"
                            name="seriesConfirmed"
                            value="yes"
                            required
                        />
                        Apply changed details to{" "}
                        {value === "ALL"
                            ? (initial.totalCount ?? "all")
                            : (initial.futureCount ?? "the matching")}{" "}
                        existing occurrences and future payments.
                    </FieldLabel>
                    <FieldDescription>
                        {value === "FUTURE"
                            ? `Selects payments from the saved scheduled date ${initial.scheduledFor}. Schedule changes create a separate continuation; earlier payments keep their existing schedule. `
                            : ""}
                        {value === "ALL"
                            ? "Changing the date moves the whole repeat schedule. "
                            : "Date and frequency changes move the selected and following payments. "}
                        Unchanged details and individual overrides are
                        preserved. Deleted and skipped occurrences stay
                        excluded.
                    </FieldDescription>
                </Field>
            )}
            {error && (
                <FieldError id="edit-scope-error" role="alert">
                    {error}
                </FieldError>
            )}
        </FieldSet>
    )
}
