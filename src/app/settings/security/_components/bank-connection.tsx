import { headers } from "next/headers"
import { AddBank, ConnectBank } from "./add-bank"
import { BankBalances } from "./bank-balances"
import { ChevronDown, Landmark } from "lucide-react"
import { requireVerifiedSession } from "@/lib/auth/session"
import {
    connectionSummaries,
    bankMode,
    canUseBank,
} from "@/lib/enable-banking/consent"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"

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
    const multiBank = mode !== "sandbox"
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
    const guidance =
        mode === "preview" ? (
            <p>
                These sample banks use fictional accounts. No bank sign-in is
                needed.
            </p>
        ) : (
            <>
                <p>
                    Enable Banking can only read account details and balances.
                    CentScope won’t request transactions or initiate payments.
                    {multiBank &&
                        " Link your personal account in Greece in the Enable Banking control panel first."}
                </p>
                <p>
                    Your bank may shorten access. Connections are private to you
                    and stay encrypted across sign-ins.
                </p>
            </>
        )
    return (
        <section
            id={multiBank ? "connected-banks" : "mock-bank"}
            aria-labelledby="bank-heading"
            className="scroll-mt-8 space-y-3"
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                    className="flex items-center gap-2 text-lg font-semibold"
                    id="bank-heading"
                >
                    <Landmark className="size-4" aria-hidden />
                    {multiBank ? "Connected banks" : "Mock bank"}
                </h2>
                {multiBank && (
                    <AddBank
                        userId={user.id}
                        connected={connections.map((c) => c.institution)}
                    >
                        {connections.length > 0 && guidance}
                    </AddBank>
                )}
            </div>
            {mode === "preview" && (
                <p className="text-xs text-muted-foreground">
                    Local preview · Sample banks and links reset on restart.
                </p>
            )}
            {notice && (
                <p role="status" className="text-sm">
                    {notice}
                </p>
            )}
            {connections.length === 0 ? (
                <div className="space-y-2 text-sm text-muted-foreground">
                    {guidance}
                    {!multiBank && <ConnectBank userId={user.id} />}
                </div>
            ) : (
                <Card className="gap-0 divide-y py-0">
                    {connections.map((connection) => {
                        const name = multiBank
                            ? connection.institution
                            : "mock bank"
                        const expiry = new Date(
                            connection.expires
                        ).toLocaleString("en-GB", {
                            timeZone: "Europe/Athens",
                            dateStyle: "medium",
                            timeStyle: "short",
                        })
                        return (
                            <details
                                key={connection.revision}
                                className="group/bank"
                            >
                                <summary className="cursor-pointer list-none hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                                    <h3 className="flex min-h-12 items-center gap-3 px-4 py-3">
                                        <span className="min-w-0 flex-1 font-medium wrap-anywhere">
                                            {name}
                                        </span>
                                        <Badge
                                            variant={
                                                connection.expired
                                                    ? "warning"
                                                    : "secondary"
                                            }
                                        >
                                            {connection.expired
                                                ? "Reconnect needed"
                                                : "Connected"}
                                        </Badge>
                                        <ChevronDown
                                            className="size-4 shrink-0 text-muted-foreground group-open/bank:rotate-180"
                                            aria-hidden
                                        />
                                    </h3>
                                </summary>
                                <div className="space-y-3 px-4 pb-4">
                                    <p className="text-sm text-muted-foreground">
                                        {connection.expired
                                            ? "Access ended. Reconnect to resume checks."
                                            : `Read-only access until ${expiry} (Athens time).`}
                                    </p>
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
                                        Reconnecting keeps links only when the
                                        same account and currency can be
                                        verified.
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
                                            Only this bank’s links will be
                                            removed. Saved checks stay in place.
                                        </p>
                                    </form>
                                </div>
                            </details>
                        )
                    })}
                </Card>
            )}
        </section>
    )
}
