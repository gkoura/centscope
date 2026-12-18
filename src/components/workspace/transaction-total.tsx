"use client"

import { Check } from "lucide-react"
import { useRouter, useSearchParams } from "next/navigation"
import { useTransition, type ReactNode } from "react"

export function TransactionTotal({
    type,
    children,
    className,
}: {
    type?: "INCOME" | "EXPENSE"
    children: ReactNode
    className: string
}) {
    const router = useRouter()
    const query = useSearchParams()
    const [pending, startTransition] = useTransition()
    if (!type) return <div className={className}>{children}</div>
    const active = query.get("type") === type
    return (
        <button
            type="button"
            aria-pressed={active}
            aria-busy={pending}
            className={`${className} relative cursor-pointer text-left hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-pressed:bg-primary/10 aria-pressed:ring-1 aria-pressed:ring-primary aria-pressed:ring-inset`}
            onClick={() => {
                const next = new URLSearchParams(query)
                next.delete("before")
                next.delete("after")
                if (active) next.delete("type")
                else next.set("type", type)
                startTransition(() =>
                    router.push(`?${next}`, { scroll: false })
                )
            }}
        >
            {children}
            {active && (
                <Check
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 size-3 text-primary"
                />
            )}
        </button>
    )
}
