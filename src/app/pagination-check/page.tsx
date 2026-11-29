"use client"

import { Suspense } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { TransactionPageSize } from "@/components/workspace/transaction-page-size"
import { PeriodControls } from "@/components/workspace/period-controls"
import { resolveAccountPeriod, periodQuery } from "@/lib/account-period"
import { transactionPagination, transactionPageSizeQuery } from "@/lib/transaction-pagination"

function Fixture() {
    const search = useSearchParams()
    const query = Object.fromEntries(search)
    const period = resolveAccountPeriod(query, "2026-11-29")
    const pagination = transactionPagination(period, query)
    const offset = pagination.unpaginated ? 0 : Number(query.before || 0)
    const count = pagination.unpaginated ? 125 : Math.min(pagination.pageSize,125-offset)
    const current = {q:"Fixture",wallet:"bank",status:"POSTED",...periodQuery(period),...transactionPageSizeQuery(pagination)}
    return <main className="mx-auto flex max-w-2xl flex-col gap-3 p-6">
        <h1>Transactions fixture</h1>
        <PeriodControls period={period} basePath="/pagination-check" query={current} />
        <TransactionPageSize basePath="/pagination-check" query={query} pagination={pagination} shown={count} total={125} />
        <ul aria-label="Fixture transactions">{Array.from({length:count},(_,i)=><li key={i}>Fixture transaction {offset+i+1}</li>)}</ul>
        {!pagination.unpaginated && <nav aria-label="Transaction pages">
            {offset>0 && <Link href={`/pagination-check?${new URLSearchParams({...current,...(offset>pagination.pageSize?{before:String(offset-pagination.pageSize)}:{})})}`}>Newer</Link>}
            {offset+count<125 && <Link href={`/pagination-check?${new URLSearchParams({...current,before:String(offset+count)})}`}>Older</Link>}
        </nav>}
    </main>
}
export default function Page() {return <Suspense fallback={<p>Loading fixture…</p>}><Fixture /></Suspense>}
