import test from "node:test"
import assert from "node:assert/strict"
import { canonicalWorkspaceRequest } from "../../src/lib/workspace-cache-policy.ts"

const today = "2026-11-29"
const request = (query, resource = "transactions") =>
    canonicalWorkspaceRequest({ resource, accountId: "account", query }, today)

test("every transaction period ignores legacy sizes and cursors without dropping filters", () => {
    for (const period of [
        { view: "month", month: "2026-11" },
        { view: "year", year: "2026" },
        { view: "all" },
        { view: "custom", from: "2026-01-01", to: "2026-11-30" },
    ]) {
        const query = {
            ...period,
            q: "subscription",
            wallet: "bank",
            status: "POSTED",
            type: "EXPENSE",
        }
        for (const pageSize of ["25", "50", "100", "all"]) {
            for (const resource of ["transactions", "activity"]) {
                assert.deepEqual(
                    request(
                        { ...query, pageSize, before: "old", after: "new" },
                        resource
                    ),
                    request(query, resource)
                )
            }
        }
        assert.equal(request(query).query.q, query.q)
        assert.equal(request(query).query.wallet, query.wallet)
        assert.equal(request(query).query.status, query.status)
        assert.equal(request(query).query.type, query.type)
    }
})
