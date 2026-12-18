"use client"

import { useState, type ReactNode } from "react"
import { ChevronDown } from "lucide-react"

export function OverviewSection({
    id,
    title,
    icon,
    action,
    children,
}: {
    id: string
    title: string
    icon: ReactNode
    action?: ReactNode
    children: ReactNode
}) {
    const [open, setOpen] = useState(false)
    return (
        <section
            id={id}
            aria-labelledby={id + "-heading"}
            className="min-w-0 rounded-2xl border bg-card text-card-foreground"
        >
            <div className="flex items-center gap-2 pr-3 sm:pr-5">
                <h2 id={id + "-heading"} className="min-w-0 flex-1">
                    <button
                        type="button"
                        aria-expanded={open}
                        aria-controls={id + "-content"}
                        onClick={() => setOpen(!open)}
                        className="group flex min-h-16 w-full cursor-pointer items-center gap-2 rounded-2xl py-3 pl-3 text-left text-sm font-semibold hover:text-primary focus-visible:outline-2 focus-visible:outline-ring sm:gap-3 sm:pl-5"
                    >
                        {icon}
                        <span className="min-w-0 wrap-anywhere">{title}</span>
                        <ChevronDown
                            className="ml-auto size-4 shrink-0 text-muted-foreground group-aria-expanded:rotate-180"
                            aria-hidden="true"
                        />
                    </button>
                </h2>
                {action}
            </div>
            <div id={id + "-content"} hidden={!open} className="border-t">
                {children}
            </div>
        </section>
    )
}
