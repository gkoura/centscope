"use client"

import {
    createContext,
    useContext,
    useEffect,
    useRef,
    useState,
    type ReactNode,
    type Dispatch,
    type SetStateAction,
} from "react"
import { useWorkspaceScope } from "./workspace-cache-provider"
import type { BankSource } from "@/lib/enable-banking/balances"

export type BankSelection = BankSource & {
    label: string
    mode: "sandbox" | "live"
}

type Draft = {
    userId: string
    walletId: string
    amount: string
    paused: boolean
    autoRead?: boolean
    bank?: BankSelection & {
        currency: string
        date: string | null
        type: string
    }
}

const WalletCheckContext = createContext<{
    draft: Draft | null
    setDraft: Dispatch<SetStateAction<Draft | null>>
} | null>(null)

export function useWalletCheck() {
    const value = useContext(WalletCheckContext)
    if (!value) throw new Error("Missing wallet check provider")
    return value
}

// The account layout survives transaction forms and filter changes. Drafts
// live only in this tab, outside the persisted workspace query cache.
export function WalletCheckProvider({ children }: { children: ReactNode }) {
    const { userId } = useWorkspaceScope()
    const [draft, setDraft] = useState<Draft | null>(null)
    const awaySince = useRef<number | null>(null)
    if (draft && draft.userId !== userId) setDraft(null)

    const active = Boolean(draft)
    useEffect(() => {
        if (!active) {
            awaySince.current = null
            return
        }
        function leave() {
            awaySince.current ??= Date.now()
        }
        function resume() {
            if (document.hidden) return leave()
            if (
                awaySince.current !== null &&
                Date.now() - awaySince.current >= 15 * 60_000
            ) {
                setDraft((current) =>
                    current?.amount ? { ...current, paused: true } : current
                )
            }
            awaySince.current = null
        }
        resume()
        document.addEventListener("visibilitychange", resume)
        window.addEventListener("pagehide", leave)
        window.addEventListener("pageshow", resume)
        return () => {
            leave()
            document.removeEventListener("visibilitychange", resume)
            window.removeEventListener("pagehide", leave)
            window.removeEventListener("pageshow", resume)
        }
    }, [active])

    return (
        <WalletCheckContext.Provider value={{ draft, setDraft }}>
            {children}
        </WalletCheckContext.Provider>
    )
}
