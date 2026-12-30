"use client"

import { useState, type ReactNode } from "react"
import { Plus } from "lucide-react"
import { Button } from "@/components/ui/button"

export function ConnectBank({
    userId,
    institution,
    choices,
    onCancel,
}: {
    userId: string
    institution?: string
    choices?: string[]
    onCancel?: () => void
}) {
    return (
        <form
            method="post"
            action="/api/banking?action=connect"
            className="flex flex-wrap items-end gap-3"
        >
            <input type="hidden" name="userId" value={userId} />
            {choices ? (
                <label className="grid w-full min-w-0 gap-1 text-sm">
                    Bank in Greece
                    <select
                        required
                        name="institution"
                        defaultValue=""
                        className="rounded-lg border bg-background px-3 py-2"
                    >
                        <option disabled value="">
                            Select a bank
                        </option>
                        {choices.map((name) => (
                            <option key={name}>{name}</option>
                        ))}
                    </select>
                </label>
            ) : (
                <input type="hidden" name="institution" value={institution} />
            )}
            <label className="grid gap-1 text-sm">
                Request access for
                <select
                    name="days"
                    defaultValue="90"
                    className="rounded-lg border bg-background px-3 py-2"
                >
                    <option value="90">Up to 90 days</option>
                    <option value="1">One day</option>
                </select>
            </label>
            <Button
                type="submit"
                size="lg"
                variant={institution ? "outline" : "default"}
            >
                {institution ? "Reconnect " + institution : "Connect bank"}
            </Button>
            {onCancel && (
                <Button variant="ghost" type="button" onClick={onCancel}>
                    Cancel
                </Button>
            )}
        </form>
    )
}

export function AddBank({
    userId,
    connected,
    children,
}: {
    children: ReactNode
    userId: string
    connected: string[]
}) {
    const [names, setNames] = useState<string[] | null>(null)
    const [loading, setLoading] = useState(false)
    const [failed, setFailed] = useState(false)
    async function discover() {
        setLoading(true)
        setFailed(false)
        try {
            const response = await fetch("/api/banking?directory", {
                headers: { "X-CentScope-User": userId },
                cache: "no-store",
                signal: AbortSignal.timeout(25000),
            })
            if (!response.ok) throw new Error()
            const banks: string[] = await response.json()
            setNames(banks)
        } catch {
            setFailed(true)
        } finally {
            setLoading(false)
        }
    }
    const choices = names?.filter((name) => !connected.includes(name))
    if (choices?.length)
        return (
            <div className="w-full min-w-0 space-y-3 text-sm">
                {children && (
                    <div className="space-y-2 text-muted-foreground">
                        {children}
                    </div>
                )}
                <ConnectBank
                    userId={userId}
                    choices={choices}
                    onCancel={() => setNames(null)}
                />
            </div>
        )
    return (
        <div className="space-y-2">
            <Button onClick={discover} disabled={loading}>
                <Plus aria-hidden />
                {loading ? "Loading banks…" : "Add bank"}
            </Button>
            {failed && (
                <p role="status">Couldn’t load the bank list. Try again.</p>
            )}
            {choices && <p role="status">No more supported banks found.</p>}
        </div>
    )
}
