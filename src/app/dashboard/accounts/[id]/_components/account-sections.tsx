import Link from "next/link"
import { Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { CachedWallets } from "@/components/workspace/cached-wallets"
export async function AccountWallets({
    params,
}: {
    params: Promise<{ id: string }>
}) {
    return <CachedWallets embedded accountId={(await params).id} />
}
export { TransactionWorkspace as AccountTransactions } from "./transaction-workspace"

export async function AddWalletAction({
    params,
}: {
    params: Promise<{ id: string }>
}) {
    const { id } = await params
    return (
        <Button
            variant="outline"
            size="lg"
            className="w-28"
            nativeButton={false}
            render={<Link href={`/dashboard/accounts/${id}/wallets/new`} />}
        >
            <Plus aria-hidden="true" /> Add wallet
        </Button>
    )
}
