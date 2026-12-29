import { headers } from "next/headers"
import { AddBank, ConnectBank } from "./add-bank"
import { BankBalances } from "./bank-balances"
import { Landmark } from "lucide-react"
import { requireVerifiedSession } from "@/lib/auth/session"
import {
    connectionSummaries,
    bankMode,
    canUseBank,
} from "@/lib/enable-banking/consent"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
    Card,
    CardTitle,
    CardHeader,
    CardDescription,
    CardContent,
} from "@/components/ui/card"

const notices = new Map([
    [
        "cancelled",
        "Authorization was cancelled or declined. You can try again.",
    ],
    [
        "invalid",
        "This request expired or belongs to another sign-in. Start again in this browser.",
    ],
    [
        "failed",
        "Couldn’t open Enable Banking. Check application activation and callback settings.",
    ],
    [
        "exchange-failed",
        "Unable to connect. Check that you linked this account in the Enable Banking control panel and authorized balance access.",
    ],
    [
        "revoke-failed",
        "Couldn’t confirm that access was revoked. Try disconnecting again.",
    ],
    [
        "connected",
        "Bank connected. You can now link its accounts from Overview.",
    ],
    ["disconnected", "Bank disconnected and wallet links removed."],
    [
        "prior-revoke-failed",
        "Reconnected. Check the previous consent in your bank app because we couldn’t confirm its revocation.",
    ],
])

export async function BankConnection({
    searchParams,
}: Pick<PageProps<"/settings/security">, "searchParams">) {
    const mode = bankMode(await headers())
    if (!mode) return null
    const { user } = await requireVerifiedSession()
    if (!canUseBank(mode, user)) return null
    const live = mode === "live"
    const connections = await connectionSummaries({
        userId: user.id,
        mode,
    }).catch(() => undefined)
    if (connections === undefined)
        return (
            <p role="status">
                Bank connections are temporarily unavailable. You can still
                check wallets manually.
            </p>
        )
    const { bank } = await searchParams
    const notice = typeof bank === "string" ? notices.get(bank) : null
    return (
        <section
            id={live ? "connected-banks" : "mock-bank"}
            aria-labelledby="bank-heading"
            className="scroll-mt-8 space-y-4"
        >
            <h2
                className="flex items-center gap-2 text-lg font-semibold"
                id="bank-heading"
            >
                <Landmark className="size-4" aria-hidden />
                {live ? "Connected banks" : "Mock bank"}
            </h2>
            {notice && (
                <p role="status" className="text-sm">
                    {notice}
                </p>
            )}
            <Card>
                <CardHeader>
                    <CardTitle>
                        {live ? "Personal accounts in Greece" : "Sandbox"}
                    </CardTitle>
                    <CardDescription>
                        Enable Banking provides read-only access to account
                        details and balances. CentScope won’t request
                        transactions or initiate payments.
                        {live &&
                            " Link the account in the Enable Banking control panel first."}
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                    {live ? (
                        <AddBank
                            userId={user.id}
                            connected={connections.map((c) => c.institution)}
                        />
                    ) : (
                        !connections.length && <ConnectBank userId={user.id} />
                    )}
                    <p className="text-xs text-muted-foreground">
                        Your bank may set a shorter duration. Connections are
                        private to you and stay encrypted across sign-ins.
                    </p>
                </CardContent>
            </Card>
            {connections.map((connection) => {
                const name = live ? connection.institution : "mock bank"
                const expiry = new Date(connection.expires).toLocaleString(
                    "en-GB",
                    {
                        timeZone: "Europe/Athens",
                        dateStyle: "medium",
                        timeStyle: "short",
                    }
                )
                return (
                    <Card key={connection.revision}>
                        <CardHeader>
                            <CardTitle className="flex flex-wrap items-center gap-2">
                                <h3>{name}</h3>
                                <Badge variant="secondary">
                                    {connection.expired
                                        ? "Reconnect needed"
                                        : "Connected"}
                                </Badge>
                            </CardTitle>
                            <CardDescription>
                                {connection.expired
                                    ? "Access ended. Reconnect to resume checks."
                                    : `Read-only access until ${expiry} (Athens time).`}
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            {connection.labels.map((label, account) => (
                                <BankBalances
                                    key={account}
                                    label={label}
                                    userId={user.id}
                                    account={account}
                                    revision={connection.revision}
                                    expires={connection.expires}
                                />
                            ))}
                            <ConnectBank
                                userId={user.id}
                                institution={connection.institution}
                            />
                            <p className="text-xs text-muted-foreground">
                                Reconnecting keeps links only when the same
                                account and currency can be verified.
                            </p>
                            <form
                                method="post"
                                action="/api/banking?action=disconnect"
                                className="space-y-2 border-t pt-3"
                            >
                                <input
                                    type="hidden"
                                    name="userId"
                                    value={user.id}
                                />
                                <input
                                    type="hidden"
                                    name="revision"
                                    value={connection.revision}
                                />
                                <Button type="submit" variant="outline">
                                    Disconnect {name}
                                </Button>
                                <p className="text-xs text-muted-foreground">
                                    Only this bank’s links will be removed.
                                    Saved checks stay in place.
                                </p>
                            </form>
                        </CardContent>
                    </Card>
                )
            })}
        </section>
    )
}
