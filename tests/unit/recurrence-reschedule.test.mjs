import test from "node:test"
import assert from "node:assert/strict"
import { seriesDateChange } from "../../src/lib/recurrence-reschedule.ts"

const monthly = {
    frequency: "MONTHLY",
    interval: 1,
    timezone: "Europe/Athens",
    endsOn: null,
    endAfter: null,
    occurrenceStatus: "PENDING",
}

test("monthly dates rebase from a later occurrence and clamp without drifting", () => {
    const change = seriesDateChange(
        "2026-01-15",
        monthly,
        monthly,
        "2026-03-15",
        "2026-03-31"
    )
    assert.equal(change.startsOn, "2026-01-31")
    assert.deepEqual(
        ["2026-01-15", "2026-02-15", "2026-03-15", "2026-04-15"].map(
            change.scheduledDate
        ),
        ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]
    )
})

test("rebasing a month-end schedule onto an ordinary day keeps a consistent day", () => {
    const change = seriesDateChange(
        "2026-01-31",
        monthly,
        monthly,
        "2026-02-28",
        "2026-02-10"
    )
    assert.equal(change.startsOn, "2026-01-10")
    assert.equal(change.scheduledDate("2026-03-31"), "2026-03-10")
    assert.equal(
        change.transactionDate("2026-03-31", "2026-04-02", false),
        "2026-03-12"
    )
    assert.equal(
        change.transactionDate("2026-02-28", "2026-03-01", true),
        "2026-02-10"
    )
})

test("weekly interval and year rollover are retained", () => {
    const settings = { ...monthly, frequency: "WEEKLY", interval: 2 }
    const change = seriesDateChange(
        "2026-12-01",
        settings,
        settings,
        "2026-12-15",
        "2027-01-02"
    )
    assert.equal(change.startsOn, "2026-12-19")
    assert.equal(change.scheduledDate("2026-12-29"), "2027-01-16")
})

test("leap-day schedules retain clamping and recover leap day", () => {
    const yearly = { ...monthly, frequency: "YEARLY" }
    const change = seriesDateChange(
        "2024-02-10",
        yearly,
        yearly,
        "2024-02-10",
        "2024-02-29"
    )
    assert.equal(change.scheduledDate("2025-02-10"), "2025-02-28")
    assert.equal(change.scheduledDate("2028-02-10"), "2028-02-29")
})

test("date bounds and incompatible historical cadence reject before persistence", () => {
    assert.throws(
        () =>
            seriesDateChange(
                "2026-01-15",
                monthly,
                monthly,
                "2026-03-15",
                "0001-01-01"
            ),
        /outside supported/
    )
    const change = seriesDateChange(
        "2026-01-15",
        monthly,
        monthly,
        "2026-01-15",
        "9999-12-15"
    )
    assert.throws(() => change.scheduledDate("2026-02-15"), /outside supported/)
    assert.throws(
        () => change.scheduledDate("2026-01-16"),
        /previous frequency/
    )
})
