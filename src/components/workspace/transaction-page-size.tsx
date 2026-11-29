"use client"

import { useId, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Field, FieldLabel } from "@/components/ui/field"
import { NativeSelect } from "@/components/ui/native-select"
import {
    transactionPageSizes,
    transactionPageSizeHref,
    type transactionPagination,
    type TransactionPageSize,
} from "@/lib/transaction-pagination"
import type { TransactionQuery } from "@/lib/transaction-filters"

export function TransactionPageSize({
    basePath,
    query,
    pagination,
    shown,
    total,
}: {
    basePath: string
    query: TransactionQuery
    pagination: ReturnType<typeof transactionPagination>
    shown: number
    total: number
}) {
    const id = useId()
    const router = useRouter()
    const [pending, startTransition] = useTransition()
    return (
        <div
            className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1"
            aria-busy={pending}
        >
            <p className="text-xs text-muted-foreground" role="status">
                {pagination.unpaginated
                    ? `All ${shown} transactions`
                    : `${shown} shown · ${total} total`}
            </p>
            {pagination.available && (
                <Field orientation="horizontal" className="w-auto gap-2">
                    <FieldLabel htmlFor={id} className="text-xs">
                        Per page
                    </FieldLabel>
                    <NativeSelect
                        id={id}
                        aria-label="Transactions per page"
                        value={String(pagination.size)}
                        disabled={pending}
                        className="[&>select]:h-11"
                        onChange={(event) => {
                            const next = event.target.value
                            const size: TransactionPageSize =
                                next === "all"
                                    ? "all"
                                    : (Number(next) as 25 | 50 | 100)
                            startTransition(() =>
                                router.push(
                                    transactionPageSizeHref(
                                        basePath,
                                        query,
                                        size
                                    ),
                                    { scroll: false }
                                )
                            )
                        }}
                    >
                        {transactionPageSizes.map((size) => (
                            <option key={size} value={String(size)}>
                                {size === "all" ? "All" : size}
                            </option>
                        ))}
                    </NativeSelect>
                </Field>
            )}
        </div>
    )
}
