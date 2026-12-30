export const rows = new Map()
export const links = new Map()
const key = ({ userId, mode, institution }) =>
    JSON.stringify([userId, mode, institution])
const matches = (row, scope) =>
    row.userId === scope.userId && row.mode === scope.mode
export const prisma = {
    bankConnection: {
        async findUnique({ where }) {
            const scope = where.userId_mode_revision
            if (scope)
                return structuredClone(
                    [...rows.values()].find(
                        (r) =>
                            matches(r, scope) && r.revision === scope.revision
                    ) ?? null
                )
            return structuredClone(
                rows.get(key(where.userId_mode_institution)) ?? null
            )
        },
        async findMany({ where, include }) {
            return [...rows.values()]
                .filter(
                    (r) =>
                        matches(r, where) &&
                        (!where.expiresAt || r.expiresAt) &&
                        (!where.pendingUntil ||
                            r.pendingUntil > where.pendingUntil.gt)
                )
                .map((row) => {
                    const link =
                        include?.links &&
                        links.get(
                            key(row) + include.links.where.accountWalletId
                        )
                    return structuredClone({
                        ...row,
                        links: link ? [link] : [],
                    })
                })
        },
        async upsert({ where, create, update }) {
            const id = key(where.userId_mode_institution)
            rows.set(id, rows.has(id) ? { ...rows.get(id), ...update } : create)
        },
        async updateMany({ where, data }) {
            const id = key(where),
                row = rows.get(id)
            if (
                !row ||
                row.revision !== where.revision ||
                ("encryptedData" in where &&
                    row.encryptedData !== where.encryptedData) ||
                ("pendingHash" in where &&
                    where.pendingHash !== row.pendingHash) ||
                (where.pendingUntil &&
                    row.pendingUntil <= where.pendingUntil.gt)
            )
                return { count: 0 }
            rows.set(id, { ...row, ...data })
            return { count: 1 }
        },
        async deleteMany({ where }) {
            const row = [...rows.values()].find(
                (r) => matches(r, where) && r.revision === where.revision
            )
            if (!row) return { count: 0 }
            rows.delete(key(row))
            return { count: 1 }
        },
    },
}
