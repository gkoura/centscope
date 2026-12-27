"use client"

export function TransactionUpdateTime({
    timestamp,
}: {
    timestamp: string | null
}) {
    return (
        <p className="text-xs text-muted-foreground" aria-live="polite">
            {timestamp ? (
                <>
                    You last updated transactions{" "}
                    <time dateTime={timestamp} className="whitespace-nowrap">
                        {new Date(timestamp).toLocaleString(undefined, {
                            dateStyle: "medium",
                            timeStyle: "short",
                        })}
                    </time>
                </>
            ) : (
                "You haven’t updated transactions yet"
            )}
        </p>
    )
}
