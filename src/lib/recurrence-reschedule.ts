import { RecurrenceError } from "./recurrence-edit.ts"
import {
    firstIndexAfter,
    scheduleDate,
    validDate,
    type RepeatInput,
} from "./recurrence-input.ts"

function checkedDate(value: string | null): string {
    if (!value || !validDate(value))
        throw new RecurrenceError(
            "The new schedule extends outside supported dates."
        )
    return value
}

/** Rebase every slot by its position, retaining month-end clamping without drift. */
export function seriesDateChange(
    start: string,
    before: RepeatInput,
    after: RepeatInput,
    selectedSlot: string,
    date: string,
    scope: "ALL" | "FUTURE" = "ALL",
    savedSlots?: string[]
) {
    // Older cadence edits only changed future generation, leaving mixed historical
    // slots. Normalize those by saved order when their old indexes are ambiguous.
    const ordered = savedSlots ? [...new Set(savedSlots)].sort() : []
    const legacyIndexes = ordered.some((slot) => {
        const index =
            slot === start ? 0 : firstIndexAfter(start, before, slot) - 1
        return (
            scheduleDate(start, before.frequency, before.interval, index) !==
            slot
        )
    })
        ? new Map(ordered.map((slot, index) => [slot, index]))
        : null
    const indexOf = (slot: string) => {
        const legacyIndex = legacyIndexes?.get(slot)
        if (legacyIndex !== undefined) return legacyIndex
        const index =
            slot === start ? 0 : firstIndexAfter(start, before, slot) - 1
        if (
            scheduleDate(start, before.frequency, before.interval, index) !==
            slot
        )
            throw new RecurrenceError(
                "This series contains dates from a previous frequency. Change individual dates or start a new series."
            )
        return index
    }
    const selectedIndex = indexOf(selectedSlot)
    const startsOn =
        scope === "FUTURE"
            ? checkedDate(date)
            : checkedDate(
                  scheduleDate(
                      date,
                      after.frequency,
                      after.interval,
                      -selectedIndex
                  )
              )
    const scheduledDate = (slot: string) =>
        checkedDate(
            scheduleDate(
                startsOn,
                after.frequency,
                after.interval,
                indexOf(slot) - (scope === "FUTURE" ? selectedIndex : 0)
            )
        )
    if (scheduledDate(selectedSlot) !== date)
        throw new RecurrenceError(
            "That date cannot be used at this position in the repeat schedule. Edit the first occurrence to set the series date."
        )
    return {
        startsOn,
        scheduledDate,
        transactionDate(slot: string, actual: string, selected: boolean) {
            if (selected) return date
            // Preserve the displacement of individually moved occurrences.
            const offset = new Date(actual).getTime() - new Date(slot).getTime()
            const shifted = new Date(
                new Date(scheduledDate(slot)).getTime() + offset
            )
            return checkedDate(
                Number.isFinite(shifted.getTime())
                    ? shifted.toISOString().slice(0, 10)
                    : null
            )
        },
    }
}
