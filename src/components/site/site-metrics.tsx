"use client"

import { useState, useSyncExternalStore } from "react"
import { usePathname } from "next/navigation"
import { Analytics } from "@vercel/analytics/next"
import { SpeedInsights } from "@vercel/speed-insights/next"
import { Switch } from "@/components/ui/switch"

const preferenceKey = "centscope.site-metrics.v1"
const publicPages = new Set(["/", "/privacy", "/terms"])

function consented() {
    try {
        return localStorage.getItem(preferenceKey) === "yes"
    } catch {
        return false
    }
}

function subscribe(update: () => void) {
    window.addEventListener("storage", update)
    window.addEventListener(preferenceKey, update)
    return () => {
        window.removeEventListener("storage", update)
        window.removeEventListener(preferenceKey, update)
    }
}

function useConsent() {
    return useSyncExternalStore(subscribe, consented, () => false)
}

// SDK scripts can outlive a React component after navigation or withdrawal.
// Check the current choice and both paths again before sending each event.
function publicEvent<T extends { url: string }>(event: T) {
    if (!consented() || !publicPages.has(location.pathname)) return null
    const url = new URL(event.url, location.origin)
    if (url.origin !== location.origin || !publicPages.has(url.pathname))
        return null
    return { ...event, url: url.origin + url.pathname }
}

export function SiteMetrics() {
    const pathname = usePathname()
    const enabled = useConsent()
    if (!enabled || !publicPages.has(pathname)) return null
    return (
        <>
            <Analytics beforeSend={publicEvent} />
            <SpeedInsights beforeSend={publicEvent} />
        </>
    )
}

export function MetricsPreference() {
    const enabled = useConsent()
    const [error, setError] = useState(false)
    function change(next: boolean) {
        try {
            if (next) localStorage.setItem(preferenceKey, "yes")
            else localStorage.removeItem(preferenceKey)
            window.dispatchEvent(new Event(preferenceKey))
            setError(false)
        } catch {
            setError(true)
        }
    }
    return (
        <div>
            <div className="flex items-center justify-between gap-5 rounded-xl border bg-muted/40 p-4">
                <label
                    htmlFor="allow-metrics"
                    className="cursor-pointer text-sm font-medium"
                >
                    Allow site metrics on this browser
                </label>
                <Switch
                    id="allow-metrics"
                    size="lg"
                    checked={enabled}
                    onCheckedChange={change}
                />
            </div>
            {error && (
                <p role="alert" className="mt-2 text-sm">
                    Your browser couldn’t save this choice. Check site storage
                    settings.
                </p>
            )}
        </div>
    )
}
