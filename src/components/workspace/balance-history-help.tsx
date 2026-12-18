"use client"

import { Info } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
    Popover,
    PopoverContent,
    PopoverTitle,
    PopoverTrigger,
} from "@/components/ui/popover"

export function BalanceHistoryHelp() {
    return (
        <Popover>
            <PopoverTrigger
                openOnHover
                delay={200}
                closeDelay={150}
                render={
                    <Button variant="ghost" size="icon" className="size-11" />
                }
                aria-label="How balance history works"
            >
                <Info aria-hidden="true" />
            </PopoverTrigger>
            <PopoverContent
                align="start"
                className="w-80 max-w-[calc(100vw-2rem)] gap-3 p-4 text-sm leading-relaxed motion-reduce:animate-none"
            >
                <PopoverTitle>How balance history works</PopoverTitle>
                <p>
                    This chart shows a running balance at the end of each month,
                    using posted entries only. Pending transactions are
                    excluded.
                </p>
                <p>
                    Actual counts the full payment in the month paid. Smoothed
                    divides spread expenses across their assigned months. For
                    example, a 1,200 € payment spread over 12 months counts as
                    100 € each month.
                </p>
                <p>
                    L12M shows the last 12 completed months plus this month.
                    Through this month starts with the first posted payment,
                    opening balance, or allocation for this currency.
                </p>
                <p>
                    Net change is the ending balance minus the balance before
                    the first month shown. It includes opening balances and
                    transfers that change this currency’s total.
                </p>
                <p className="text-muted-foreground">
                    This month includes posted entries recorded so far.
                </p>
            </PopoverContent>
        </Popover>
    )
}
