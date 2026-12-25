"use client"

import {
    TransactionWalletAmounts,
    walletAmountTotal,
} from "./transaction-wallet-amounts"
import type { TransactionAllocation } from "@/lib/transaction-allocations"

import Link from "next/link"
import { ChevronDown } from "lucide-react"
import {
    Collapsible,
    CollapsibleContent,
    CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { TransactionCategoryPicker } from "./transaction-category-picker"
import { RecurrenceFields, type RecurrenceEditing } from "./recurrence-fields"
import { RecurrenceEditScope } from "./recurrence-edit-scope"
import type { EditScope } from "@/lib/recurrence-input"
import { ExpenseSpreadFields, type SpreadDraft } from "./expense-spread-fields"
import {
    categorySpread,
    type CategorySpreadDefaults,
    type ExpenseSpread,
} from "@/lib/expense-spread"
import type { TransactionDraft } from "@/lib/transaction-duplicate"
import { useActionState, useMemo, useState } from "react"
import {
    createTransaction,
    updateTransaction,
} from "@/app/dashboard/accounts/[id]/transactions/actions"
import {
    transactionTypes,
    type TransactionFormState,
} from "@/lib/transaction-input"
import { DatePicker } from "@/components/ui/date-picker"
import {
    Combobox,
    ComboboxInput,
    ComboboxContent,
    ComboboxList,
    ComboboxItem,
    ComboboxGroup,
    ComboboxLabel,
} from "@/components/ui/combobox"
import {
    indexSuggestions,
    matchSuggestions,
    type NameMatch,
} from "@/lib/transaction-suggestions"
import type { TransactionSuggestion } from "@/lib/transaction-input"
import { StatusSwitch } from "./status-switch"
import { Button } from "@/components/ui/button"
import { FieldLabelWithHelp } from "@/components/ui/field-help"
import { Textarea } from "@/components/ui/textarea"
import {
    Field,
    FieldDescription,
    FieldError,
    FieldGroup,
    FieldLabel,
} from "@/components/ui/field"
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"

function TransactionSelect({
    name,
    label,
    value,
    options,
    onChange,
    error,
    description,
}: {
    name: string
    label: string
    value: string
    options: readonly { value: string; label: string }[]
    onChange: (value: string) => void
    error?: string
    description?: string
}) {
    const id = `transaction-${name}`
    return (
        <Field data-invalid={Boolean(error)}>
            {description ? (
                <FieldLabelWithHelp htmlFor={id} label={label}>
                    {description}
                </FieldLabelWithHelp>
            ) : (
                <FieldLabel htmlFor={id}>{label}</FieldLabel>
            )}
            <Select
                name={name}
                value={value || null}
                items={options}
                onValueChange={(next) => {
                    if (next) onChange(next)
                }}
            >
                <SelectTrigger
                    id={id}
                    data-flow={
                        name === "type"
                            ? value === "INCOME"
                                ? "income"
                                : "expense"
                            : undefined
                    }
                    className="w-full"
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? `${id}-error` : undefined}
                >
                    <SelectValue placeholder="Choose an option" />
                </SelectTrigger>
                <SelectContent>
                    <SelectGroup>
                        {options.map((option) => (
                            <SelectItem
                                key={option.value}
                                value={option.value}
                                data-flow={
                                    name === "type"
                                        ? option.value === "INCOME"
                                            ? "income"
                                            : "expense"
                                        : undefined
                                }
                            >
                                {option.label}
                            </SelectItem>
                        ))}
                    </SelectGroup>
                </SelectContent>
            </Select>
            {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
        </Field>
    )
}

type CategoryChoice = CategorySpreadDefaults & {
    id: string
    name: string
    type: "EXPENSE" | "INCOME"
    parentId: string | null
}
const initialState: TransactionFormState = {}

export function CreateTransactionForm({
    financialAccountId,
    requestId,
    today,
    wallets,
    categories,
    suggestions,
    editing,
    returnTo,
    initialWalletId,
    initialType = "EXPENSE",
    initialValues,
}: {
    returnTo?: string
    initialWalletId?: string
    initialType?: "EXPENSE" | "INCOME"
    initialValues?: TransactionDraft
    financialAccountId: string
    requestId: string
    today: string
    wallets: { id: string; name: string; currency: string }[]
    categories: CategoryChoice[]
    editing?: {
        recurrence?: RecurrenceEditing | null
        spread?: ExpenseSpread | null
        id: string
        version: number
        name: string
        type: "EXPENSE" | "INCOME"
        allocations?: TransactionAllocation[]
        accountWalletId: string
        categoryId: string
        amount: string
        date: string
        status: "POSTED" | "PENDING"
        notes: string
    }
    suggestions: TransactionSuggestion[]
}) {
    const initial = editing ?? initialValues
    const [extrasOpen, setExtrasOpen] = useState(
        Boolean(editing?.recurrence || initial?.spread || initial?.notes)
    )
    const [repeatEnabled, setRepeatEnabled] = useState(
        Boolean(editing?.recurrence)
    )
    const [spreadOverride, setSpreadOverride] = useState<SpreadDraft>()
    const [editScope, setEditScope] = useState<EditScope | "">(
        editing?.recurrence ? "" : "ONLY"
    )
    const seriesScope = editScope === "ALL" || editScope === "FUTURE"
    const [state, action, pending] = useActionState(
        async (previous: TransactionFormState, form: FormData) => {
            const next = await (
                editing ? updateTransaction : createTransaction
            )(previous, form)
            if (
                next.errors?.repeat ||
                next.errors?.editScope ||
                next.errors?.spread ||
                next.errors?.notes
            )
                setExtrasOpen(true)
            return next
        },
        initialState
    )
    const defaultCategory = (type: string) =>
        categories.find(
            (category) =>
                category.type === type &&
                category.name ===
                    (type === "EXPENSE" ? "Other expenses" : "Other income") &&
                !category.parentId
        )?.id ??
        categories.find(
            (category) => category.type === type && !category.parentId
        )?.id ??
        ""
    const initialCategory = categories.find(
        (category) => category.id === initial?.categoryId
    )
    const [values, setValues] = useState({
        name: initial?.name ?? "",
        type: String(initial?.type ?? initialType),
        accountWalletId: initial?.accountWalletId ?? initialWalletId ?? "",
        categoryId:
            initialCategory?.parentId ??
            initialCategory?.id ??
            (initial ? "" : defaultCategory(initialType)),
        subcategoryId: initialCategory?.parentId ? initialCategory.id : "none",
        amount: initial?.amount ?? "",
        date: initial?.date ?? today,
        status: String(initial?.status ?? "POSTED"),
        notes: initial?.notes ?? "",
    })
    const [walletRows, setWalletRows] = useState<
        TransactionAllocation[] | null
    >(
        initial?.allocations && initial.allocations.length > 1
            ? initial.allocations
            : null
    )
    // Follow the selected category and date until the user makes an explicit
    // choice. Edits and copies always start with their own saved schedule.
    const defaultSpread = initial
        ? initial.spread
        : values.type === "EXPENSE"
          ? categorySpread(
                categories.find((c) => c.id === values.subcategoryId),
                values.date
            )
          : null
    const spread = spreadOverride ?? {
        enabled: Boolean(defaultSpread),
        startMonth: defaultSpread?.startMonth ?? values.date.slice(0, 7),
        count: String(defaultSpread?.monthCount ?? 6),
    }
    const update = (key: keyof typeof values, value: string) =>
        setValues((previous) => ({ ...previous, [key]: value }))
    const options = categories
        .filter(
            (category) => category.type === values.type && !category.parentId
        )
        .map((category) => ({ value: category.id, label: category.name }))
    const nameIndex = useMemo(
        () => indexSuggestions(suggestions, categories, values.type),
        [suggestions, categories, values.type]
    )
    const matches = useMemo(
        () => matchSuggestions(nameIndex, values.name, values.type),
        [nameIndex, values.name, values.type]
    )
    // Follow refreshed saved order until the user explicitly chooses a wallet.
    const accountWalletId = values.accountWalletId || wallets[0]?.id || ""
    const transactionAmount = walletRows
        ? walletAmountTotal(walletRows)
        : values.amount
    const currency =
        wallets.find((wallet) => wallet.id === accountWalletId)?.currency ?? ""
    return (
        <form action={action} className="flex flex-col gap-4">
            <input type="hidden" name="returnTo" value={returnTo ?? ""} />
            <input
                type="hidden"
                name="financialAccountId"
                value={financialAccountId}
            />
            <input type="hidden" name="requestId" value={requestId} />
            {editing && (
                <>
                    <input
                        type="hidden"
                        name="transactionId"
                        value={editing.id}
                    />
                    <input
                        type="hidden"
                        name="expectedVersion"
                        value={editing.version}
                    />
                </>
            )}
            <input
                type="hidden"
                name="categoryId"
                value={
                    values.subcategoryId === "none"
                        ? values.categoryId
                        : values.subcategoryId
                }
            />
            <fieldset disabled={pending} className="contents">
                <FieldGroup className="gap-4 [&_[data-slot=date-picker]_[data-slot=toggle-group-item]]:h-11 [&_[data-slot=date-picker]>button]:h-11 [&_[data-slot=field-label]]:min-h-5 [&_[data-slot=field]]:gap-1.5 [&_[data-slot=select-trigger]]:h-11">
                    {editing?.recurrence && (
                        <RecurrenceEditScope
                            initial={editing.recurrence}
                            value={editScope}
                            error={state.errors?.editScope}
                            onChange={setEditScope}
                        />
                    )}
                    <div className="flex items-end justify-between gap-6">
                        <div className="min-w-0 flex-1">
                            <TransactionSelect
                                name="type"
                                label="Type"
                                value={values.type}
                                options={transactionTypes}
                                onChange={(type) =>
                                    setValues((previous) => ({
                                        ...previous,
                                        type,
                                        categoryId: defaultCategory(type),
                                        subcategoryId: "none",
                                    }))
                                }
                                error={state.errors?.type}
                            />
                        </div>
                        <div className="flex h-11 shrink-0 items-center gap-2">
                            <span className="text-sm text-muted-foreground">
                                {values.status === "POSTED"
                                    ? "Posted"
                                    : "Pending"}
                            </span>
                            <StatusSwitch
                                compact
                                name="status"
                                label="Posted transaction"
                                accessibleLabel="Posted transaction"
                                value={values.status}
                                onValueChange={(value) =>
                                    update("status", value)
                                }
                                error={state.errors?.status}
                                description="Posted affects your balance now. Pending does not. The date never changes the status automatically."
                            />
                        </div>
                    </div>
                    <Field data-invalid={Boolean(state.errors?.name)}>
                        <FieldLabelWithHelp
                            htmlFor="transaction-name"
                            label="Name"
                        >
                            Search previous names with a few words in any order,
                            or enter a new name. A suggestion can fill the
                            category, amount and wallets. You can edit them
                            before saving.
                        </FieldLabelWithHelp>
                        <input type="hidden" name="name" value={values.name} />
                        <Combobox<NameMatch>
                            key={values.type}
                            items={matches}
                            filter={null}
                            inputValue={values.name}
                            itemToStringLabel={(item) => item.name}
                            onInputValueChange={(name, details) => {
                                // A combobox normally restores its selection on blur.
                                // This field also accepts entirely new transaction names.
                                if (
                                    details.reason === "input-change" ||
                                    details.reason === "item-press"
                                )
                                    update("name", name)
                            }}
                            onValueChange={(suggestion) => {
                                if (!suggestion) return
                                const rows = suggestion.allocations
                                const reuse =
                                    rows.length > 0 &&
                                    rows.every((row) =>
                                        wallets.some(
                                            (wallet) =>
                                                wallet.id ===
                                                row.accountWalletId
                                        )
                                    )
                                if (reuse)
                                    setWalletRows(rows.length > 1 ? rows : null)
                                setValues((previous) => ({
                                    ...previous,
                                    name: suggestion.name,
                                    ...(reuse
                                        ? {
                                              accountWalletId:
                                                  rows[0].accountWalletId,
                                              amount: walletAmountTotal(rows),
                                          }
                                        : {}),
                                    ...(suggestion.categoryId
                                        ? {
                                              categoryId: suggestion.categoryId,
                                              subcategoryId:
                                                  suggestion.subcategoryId ??
                                                  "none",
                                          }
                                        : {}),
                                }))
                            }}
                        >
                            <ComboboxInput
                                id="transaction-name"
                                className="h-11"
                                showTrigger={false}
                                required
                                maxLength={120}
                                autoComplete="off"
                                autoCapitalize="sentences"
                                autoCorrect="on"
                                spellCheck={true}
                                placeholder={
                                    values.type === "EXPENSE"
                                        ? "e.g. Your favourite restaurant"
                                        : "e.g. Monthly salary"
                                }
                                aria-invalid={Boolean(state.errors?.name)}
                                aria-describedby={
                                    state.errors?.name
                                        ? "transaction-name-error"
                                        : undefined
                                }
                            />
                            {values.name.trim() && matches.length ? (
                                <ComboboxContent>
                                    <ComboboxList>
                                        <ComboboxGroup>
                                            <ComboboxLabel>
                                                Previous transactions
                                            </ComboboxLabel>
                                            {matches.map((suggestion) => (
                                                <ComboboxItem
                                                    key={suggestion.id}
                                                    value={suggestion}
                                                >
                                                    <span className="flex min-w-0 flex-col gap-0.5 py-1">
                                                        <span className="truncate">
                                                            {suggestion.name}
                                                        </span>
                                                        <span className="text-xs text-muted-foreground">
                                                            {suggestion.categoryLabel ??
                                                                "Previous transaction"}
                                                        </span>
                                                    </span>
                                                </ComboboxItem>
                                            ))}
                                        </ComboboxGroup>
                                    </ComboboxList>
                                </ComboboxContent>
                            ) : null}
                        </Combobox>
                        {state.errors?.name ? (
                            <FieldError id="transaction-name-error">
                                {state.errors.name}
                            </FieldError>
                        ) : null}
                    </Field>
                    <TransactionWalletAmounts
                        rows={
                            walletRows ?? [
                                { accountWalletId, amount: values.amount },
                            ]
                        }
                        wallets={wallets}
                        disabled={pending}
                        error={
                            state.errors?.allocations ??
                            state.errors?.amount ??
                            state.errors?.accountWalletId
                        }
                        onChange={(rows) => {
                            setWalletRows(rows.length > 1 ? rows : null)
                            setValues((previous) => ({
                                ...previous,
                                accountWalletId: rows[0].accountWalletId,
                                amount:
                                    rows.length === 1
                                        ? rows[0].amount
                                        : walletAmountTotal(rows),
                            }))
                        }}
                    />
                    <Field data-invalid={Boolean(state.errors?.date)}>
                        <FieldLabel htmlFor="transaction-date">Date</FieldLabel>
                        <DatePicker
                            id="transaction-date"
                            name="date"
                            showShortcuts
                            value={values.date}
                            onChange={(value) => update("date", value)}
                            aria-invalid={Boolean(state.errors?.date)}
                            aria-describedby={
                                state.errors?.date
                                    ? "transaction-date-error"
                                    : editing?.recurrence
                                      ? "transaction-date-description"
                                      : undefined
                            }
                        />
                        {editing?.recurrence && (
                            <FieldDescription id="transaction-date-description">
                                {editScope === "ALL"
                                    ? "The selected date sets this occurrence’s date and moves the whole repeat schedule, including past and future payments. Each payment keeps its place in the schedule."
                                    : editScope === "FUTURE"
                                      ? "The selected date moves this payment and the following repeat schedule. Earlier payments stay unchanged."
                                      : "Change this date for one payment, or choose a series scope to move the repeat schedule."}
                            </FieldDescription>
                        )}
                        {state.errors?.date ? (
                            <FieldError id="transaction-date-error">
                                {state.errors.date}
                            </FieldError>
                        ) : null}
                    </Field>
                    <TransactionCategoryPicker
                        key={values.type}
                        categories={categories.filter(
                            (category) => category.type === values.type
                        )}
                        value={
                            values.subcategoryId === "none"
                                ? values.categoryId
                                : values.subcategoryId
                        }
                        onChange={(id) => {
                            const category = categories.find(
                                (item) => item.id === id
                            )
                            setValues((previous) => ({
                                ...previous,
                                categoryId: category?.parentId ?? id,
                                subcategoryId: category?.parentId ? id : "none",
                            }))
                        }}
                        error={state.errors?.categoryId}
                    />
                    {!options.length && (
                        <Link
                            href={`/dashboard/accounts/${financialAccountId}/categories`}
                            className="text-sm underline underline-offset-4"
                        >
                            No categories available — add a category
                        </Link>
                    )}
                    <Collapsible
                        open={extrasOpen}
                        onOpenChange={setExtrasOpen}
                        className="border-t pt-2"
                    >
                        <CollapsibleTrigger
                            render={
                                <Button
                                    type="button"
                                    variant="ghost"
                                    className="group h-11 w-full justify-between px-0"
                                />
                            }
                        >
                            <span className="min-w-0 text-left whitespace-normal">
                                Extras
                                <span className="ml-2 text-xs font-normal text-muted-foreground">
                                    {[
                                        repeatEnabled ? "Repeats" : "",
                                        spread.enabled &&
                                        values.type === "EXPENSE"
                                            ? `Spread ${spread.count} mo`
                                            : "",
                                        values.notes.trim() ? "Note added" : "",
                                    ]
                                        .filter(Boolean)
                                        .join(" · ") ||
                                        "Repeat, spread & notes"}
                                </span>
                            </span>
                            <ChevronDown className="transition-transform group-aria-expanded:rotate-180 motion-reduce:transition-none" />
                        </CollapsibleTrigger>
                        <CollapsibleContent
                            keepMounted
                            className="pt-2"
                            onInvalidCapture={(event) => {
                                if (!extrasOpen) {
                                    event.preventDefault()
                                    const control = event.target as HTMLElement
                                    setExtrasOpen(true)
                                    requestAnimationFrame(() => control.focus())
                                }
                            }}
                        >
                            <FieldGroup className="gap-4">
                                <RecurrenceFields
                                    scopedSchedule
                                    initial={editing?.recurrence}
                                    onEnabledChange={setRepeatEnabled}
                                    date={values.date}
                                    error={state.errors?.repeat}
                                    scopeError={state.errors?.editScope}
                                    editScope={
                                        editing?.recurrence
                                            ? editScope
                                            : undefined
                                    }
                                    onScopeChange={setEditScope}
                                />
                                <ExpenseSpreadFields
                                    value={spread}
                                    onChange={setSpreadOverride}
                                    hasSavedSpread={Boolean(initial?.spread)}
                                    amount={transactionAmount}
                                    currency={currency}
                                    type={values.type}
                                    error={state.errors?.spread}
                                    seriesScope={seriesScope}
                                />
                                <Field
                                    data-invalid={Boolean(state.errors?.notes)}
                                >
                                    <FieldLabel htmlFor="transaction-notes">
                                        Notes (optional)
                                    </FieldLabel>
                                    <Textarea
                                        id="transaction-notes"
                                        rows={1}
                                        className="min-h-11 resize-y"
                                        placeholder="Add a note…"
                                        name="notes"
                                        value={values.notes}
                                        onChange={(event) =>
                                            update("notes", event.target.value)
                                        }
                                        maxLength={2000}
                                        aria-invalid={Boolean(
                                            state.errors?.notes
                                        )}
                                        aria-describedby={
                                            state.errors?.notes
                                                ? "transaction-notes-error"
                                                : undefined
                                        }
                                    />
                                    {state.errors?.notes ? (
                                        <FieldError id="transaction-notes-error">
                                            {state.errors.notes}
                                        </FieldError>
                                    ) : null}
                                </Field>
                                <Link
                                    href={`/dashboard/accounts/${financialAccountId}/categories`}
                                    className="text-sm underline underline-offset-4"
                                >
                                    Manage categories
                                </Link>
                            </FieldGroup>
                        </CollapsibleContent>
                    </Collapsible>
                </FieldGroup>
            </fieldset>
            {state.message ||
            state.errors?.requestId ||
            state.errors?.financialAccountId ? (
                <FieldError role="alert">
                    {state.message ??
                        state.errors?.requestId ??
                        state.errors?.financialAccountId}
                </FieldError>
            ) : null}
            <div className="flex gap-2">
                {editing && (
                    <Button
                        variant="outline"
                        className="h-11 flex-1"
                        disabled={pending}
                        nativeButton={false}
                        render={
                            <Link
                                href={
                                    returnTo ??
                                    `/dashboard/accounts/${financialAccountId}/transactions`
                                }
                            />
                        }
                    >
                        Cancel
                    </Button>
                )}
                <Button
                    type="submit"
                    className="h-11 flex-1"
                    disabled={pending || !values.categoryId}
                >
                    {pending
                        ? "Saving…"
                        : editing
                          ? "Save changes"
                          : initialValues
                            ? "Create copy"
                            : values.type === "EXPENSE"
                              ? "Add expense"
                              : "Add income"}
                </Button>
            </div>
        </form>
    )
}
