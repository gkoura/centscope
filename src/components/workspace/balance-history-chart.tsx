"use client"

import { appendCurrencySymbol, currencySymbol } from "@/lib/currency"

import { useState } from "react"
import {
    CartesianGrid,
    Line,
    LineChart,
    XAxis,
    YAxis,
    ReferenceLine,
} from "recharts"
import {
    ChartContainer,
    ChartTooltip,
    type ChartConfig,
} from "@/components/ui/chart"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { BalanceHistoryHelp } from "./balance-history-help"
import { formatWalletMoney } from "@/lib/wallet-input"
import {
    balancePeriod,
    type smoothedBalanceHistory,
} from "@/lib/smoothed-balance"
import {
    Card,
    CardHeader,
    CardTitle,
    CardDescription,
    CardContent,
} from "@/components/ui/card"

const config = {
    balance: { label: "Balance", color: "var(--primary)" },
} satisfies ChartConfig
const monthLabel = (month: string, short = false) =>
    new Intl.DateTimeFormat("en", {
        month: short ? "short" : "long",
        ...(short ? {} : { year: "numeric" }),
        timeZone: "UTC",
    }).format(new Date(`${month}-01T00:00:00Z`))
export function BalanceHistoryChart({
    series,
    defaultCurrency,
    today,
}: {
    series: ReturnType<typeof smoothedBalanceHistory>
    defaultCurrency: string
    today: string
}) {
    const [currency, setCurrency] = useState(defaultCurrency)
    const [mode, setMode] = useState<"smoothed" | "actual">("smoothed")
    const [range, setRange] = useState<"rolling" | "through-month">("rolling")
    const current =
        series.find((item) => item.currency === currency) ?? series[0]
    if (!current) return null
    const { points, net } = balancePeriod(current, mode, range)
    const last = points[points.length - 1]
    const currentMonth = today.slice(0, 7)
    const balanceLabel =
        mode === "actual" ? "Actual balance" : "Smoothed balance"
    const longRange = points.length > 13
    const netFlow =
        net === "0.00" ? undefined : net.startsWith("-") ? "expense" : "income"
    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-1">
                    <h2>Balance over time</h2>
                    <BalanceHistoryHelp />
                </CardTitle>
                <CardDescription>
                    {monthLabel(points[0].month)}
                    {points.length > 1 && ` – ${monthLabel(last.month)}`}
                </CardDescription>
                {series.length > 1 && (
                    <Tabs value={current.currency} onValueChange={setCurrency}>
                        <TabsList aria-label="Chart currency">
                            {series.map((item) => (
                                <TabsTrigger
                                    key={item.currency}
                                    value={item.currency}
                                >
                                    {currencySymbol(item.currency)}
                                </TabsTrigger>
                            ))}
                        </TabsList>
                    </Tabs>
                )}
            </CardHeader>
            <CardContent className="flex min-w-0 flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <Tabs
                        value={mode}
                        onValueChange={(value) => setMode(value as typeof mode)}
                    >
                        <TabsList
                            aria-label="Balance calculation"
                            className="group-data-horizontal/tabs:h-auto"
                        >
                            <TabsTrigger value="smoothed" className="min-h-10">
                                Smoothed
                            </TabsTrigger>
                            <TabsTrigger value="actual" className="min-h-10">
                                Actual
                            </TabsTrigger>
                        </TabsList>
                    </Tabs>
                    <Tabs
                        value={range}
                        onValueChange={(value) =>
                            setRange(value as typeof range)
                        }
                    >
                        <TabsList aria-label="Balance period" className="group-data-horizontal/tabs:h-auto">
                            <TabsTrigger value="rolling" className="min-h-10">
                                L12M
                            </TabsTrigger>
                            <TabsTrigger
                                value="through-month"
                                className="min-h-10"
                            >
                                Through this month
                            </TabsTrigger>
                        </TabsList>
                    </Tabs>
                </div>
                <div
                    aria-live="polite"
                    className="flex flex-wrap items-start justify-between gap-3 tabular-nums"
                >
                    <p className="min-w-0 text-2xl font-semibold tracking-tight wrap-anywhere">
                        <span className="sr-only">{balanceLabel} </span>
                        {formatWalletMoney(last.balance, current.currency)}
                        <span className="mt-1 block text-xs font-normal tracking-normal text-muted-foreground">
                            {monthLabel(last.month)}
                        </span>
                    </p>
                    <p className="min-w-0 text-lg leading-8 font-semibold wrap-anywhere">
                        <span data-flow={netFlow}>
                            {netFlow === "income" ? "+" : ""}
                            {formatWalletMoney(net, current.currency)}
                        </span>
                        <span className="mt-1 block text-xs font-normal text-muted-foreground">
                            Net change
                        </span>
                    </p>
                </div>
                <ChartContainer
                    config={config}
                    role="group"
                    aria-label={`${balanceLabel} in ${currencySymbol(current.currency)}`}
                    className="aspect-auto h-64 w-full min-w-0 [&_.recharts-surface:focus-visible]:outline-2 [&_.recharts-surface:focus-visible]:outline-offset-2 [&_.recharts-surface:focus-visible]:outline-ring"
                >
                    <LineChart
                        accessibilityLayer
                        data={points}
                        margin={{ top: 12, right: 12, bottom: 0, left: 0 }}
                    >
                        <CartesianGrid vertical={false} />
                        <XAxis
                            dataKey="month"
                            tickLine={false}
                            axisLine={false}
                            interval={longRange ? "preserveStartEnd" : 0}
                            minTickGap={12}
                            angle={-45}
                            textAnchor="end"
                            height={longRange ? 56 : 44}
                            tick={{ fontSize: 10 }}
                            tickMargin={8}
                            tickFormatter={(value) =>
                                longRange
                                    ? `${monthLabel(String(value), true)} ’${String(value).slice(2, 4)}`
                                    : monthLabel(String(value), true)
                            }
                        />
                        <YAxis
                            width={52}
                            tickLine={false}
                            axisLine={false}
                            tickFormatter={(value) =>
                                appendCurrencySymbol(
                                    new Intl.NumberFormat("en", {
                                        notation: "compact",
                                        maximumFractionDigits: 1,
                                    }).format(Number(value)),
                                    current.currency
                                )
                            }
                        />
                        <ReferenceLine y={0} stroke="var(--border)" />
                        <ChartTooltip
                            content={({ active, payload }) => {
                                const point = payload?.[0]?.payload as
                                    (typeof points)[number] | undefined
                                return active && point ? (
                                    <div className="grid gap-1 rounded-lg border bg-popover px-3 py-2 text-xs shadow-md">
                                        <span className="text-muted-foreground">
                                            {monthLabel(point.month)}
                                        </span>
                                        <strong className="font-medium tabular-nums">
                                            {formatWalletMoney(
                                                point.balance,
                                                current.currency
                                            )}
                                        </strong>
                                        {point.month >= currentMonth && (
                                            <span className="text-muted-foreground">
                                                Recorded entries so far
                                            </span>
                                        )}
                                    </div>
                                ) : null
                            }}
                        />
                        <Line
                            type="linear"
                            dataKey="value"
                            name={balanceLabel}
                            stroke="var(--color-balance)"
                            strokeWidth={2}
                            dot={
                                longRange
                                    ? false
                                    : {
                                          r: 3,
                                          fill: "var(--color-balance)",
                                          strokeWidth: 0,
                                      }
                            }
                            activeDot={{ r: 5 }}
                            isAnimationActive={false}
                        />
                    </LineChart>
                </ChartContainer>
                <p className="text-xs leading-5 text-muted-foreground">
                    Posted entries only. This month may be incomplete.{" "}
                    {mode === "actual"
                        ? "Expenses count in full in the month paid."
                        : "Spread expenses count across their assigned months."}
                </p>
                <details className="rounded-xl border">
                    <summary className="cursor-pointer px-4 py-3 text-xs font-medium">
                        View monthly amounts ·{" "}
                        {currencySymbol(current.currency)}
                    </summary>
                    <table className="w-full border-t text-sm">
                        <caption className="sr-only">
                            {balanceLabel} in {currencySymbol(current.currency)}
                        </caption>
                        <thead>
                            <tr>
                                <th
                                    scope="col"
                                    className="px-4 py-2 text-left font-medium"
                                >
                                    Month
                                </th>
                                <th
                                    scope="col"
                                    className="px-4 py-2 text-right font-medium"
                                >
                                    Balance
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {points.map((point) => (
                                <tr key={point.month} className="border-t">
                                    <th
                                        scope="row"
                                        className="px-4 py-2 text-left text-xs font-normal"
                                    >
                                        {monthLabel(point.month)}
                                    </th>
                                    <td className="px-4 py-2 text-right text-xs tabular-nums">
                                        {formatWalletMoney(
                                            point.balance,
                                            current.currency
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </details>
            </CardContent>
        </Card>
    )
}
