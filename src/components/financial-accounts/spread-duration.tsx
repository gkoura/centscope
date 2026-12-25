"use client"

import { Input } from "@/components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

export function SpreadDuration({
    id,
    name,
    count,
    onChange,
    invalid,
}: {
    id: string
    name: string
    count: string
    onChange: (value: string) => void
    invalid?: boolean
}) {
    return (
        <div className="flex gap-1 @xs:gap-2">
            <Input
                id={id}
                name={name}
                type="number"
                inputMode="numeric"
                className="h-11 flex-1 [appearance:textfield] px-0.5 text-center [&::-webkit-inner-spin-button]:appearance-none"
                min={2}
                max={120}
                step={1}
                value={count}
                onChange={(event) => onChange(event.target.value)}
                required
                aria-invalid={invalid}
            />
            <ToggleGroup
                variant="outline"
                spacing={0}
                aria-label="Spread duration presets"
                value={[count]}
                onValueChange={([next]) => {
                    if (next) onChange(next)
                }}
            >
                {["6", "12"].map((months) => (
                    <ToggleGroupItem
                        key={months}
                        type="button"
                        value={months}
                        aria-label={`${months} months`}
                        className="h-11 w-9 transition-none @2xs:w-11 @sm:w-16"
                    >
                        {months}
                        <span className="hidden @sm:inline">mo</span>
                    </ToggleGroupItem>
                ))}
            </ToggleGroup>
        </div>
    )
}
