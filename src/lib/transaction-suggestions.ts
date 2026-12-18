import type { TransactionSuggestion } from "./transaction-input.ts"

type Category = {
    id: string
    type: string
    name: string
    parentId: string | null
}

function normalize(name: string) {
    const words = name
        .normalize("NFKD")
        .toLowerCase()
        .replace(/\p{M}/gu, "")
        .replaceAll("ς", "σ")
        .replace(/[^\p{L}\p{N}\p{S}]+/gu, " ")
        .trim()
    return words || name.trim().toLowerCase()
}

export function indexSuggestions(
    history: TransactionSuggestion[],
    categories: Category[],
    type: string
) {
    const active = new Map(
        categories.filter((c) => c.type === type).map((c) => [c.id, c])
    )
    // History arrives newest first. A name can have multiple category choices,
    // but choosing any of them should reuse the last wallet amounts for that name.
    const latest = new Map<string, TransactionSuggestion["allocations"]>()
    return history.map((item) => {
        const literal = item.name.trim().toLowerCase()
        const key = item.type + ":" + literal
        if (!latest.has(key)) latest.set(key, item.allocations)
        const category =
            item.type === type && item.categoryId
                ? active.get(item.categoryId)
                : undefined
        const parent = category?.parentId
            ? active.get(category.parentId)
            : undefined
        const name = normalize(item.name)
        return {
            ...item,
            categoryId: parent?.id ?? category?.id ?? null,
            subcategoryId: parent ? category?.id : null,
            categoryLabel: parent
                ? `${parent.name} / ${category?.name}`
                : category?.name,
            allocations: latest.get(key) ?? [],
            literal,
            normalized: name,
            compact: name.replaceAll(" ", ""),
            words: name.split(" "),
        }
    })
}

export type NameMatch = ReturnType<typeof indexSuggestions>[number]

// Bounded prefix edits allow incomplete words, including adjacent key swaps.
function closePrefix(query: string, word: string, edits: number): boolean {
    let i = 0
    while (i < query.length && query[i] === word[i]) i++
    if (i === query.length) return true
    if (!edits || query.length > word.length + edits) return false
    const q = query.slice(i),
        w = word.slice(i)
    return (
        (q[0] === w[1] &&
            q[1] === w[0] &&
            closePrefix(q.slice(2), w.slice(2), edits - 1)) ||
        closePrefix(q.slice(1), w.slice(1), edits - 1) ||
        closePrefix(q.slice(1), w, edits - 1) ||
        closePrefix(q, w.slice(1), edits - 1)
    )
}

export function matchSuggestions(
    index: NameMatch[],
    input: string,
    type: string
) {
    const query = normalize(input)
    if (!query) return []
    const literal = input.trim().toLowerCase()
    const compact = query.replaceAll(" ", "")
    const tokens = query.split(" ")
    function rank(item: NameMatch) {
        if (item.literal === literal) return -1
        if (item.normalized === query) return 0
        if (item.compact === compact) return 1
        if (item.compact.startsWith(compact)) return 2
        if (
            tokens.every((token) =>
                item.words.some((word) => word.startsWith(token))
            )
        )
            return 3
        if (
            item.compact.includes(compact) ||
            tokens.every((token) => item.normalized.includes(token))
        )
            return 4
        const edits = compact.length >= 8 ? 2 : 1
        if (
            compact.length >= 4 &&
            Math.abs(compact.length - item.compact.length) <= edits &&
            closePrefix(compact, item.compact, edits)
        )
            return 5
        if (
            tokens.every(
                (token) =>
                    item.normalized.includes(token) ||
                    (token.length >= 4 &&
                        item.words.some((word) =>
                            closePrefix(token, word, token.length >= 8 ? 2 : 1)
                        ))
            )
        )
            return 6
        return Infinity
    }
    // Preserve newest-first ordering within each relevance tier.
    const ranked = []
    for (const item of index) {
        const score = rank(item)
        if (!Number.isFinite(score)) continue
        const priority = item.categoryId ? 0 : item.type === type ? 1 : 2
        ranked.push({ item, score, priority })
    }
    ranked.sort((a, b) => a.score - b.score || a.priority - b.priority)
    const matches: NameMatch[] = []
    const alternatives: NameMatch[] = []
    const seen = new Set<string>()
    for (const { item } of ranked) {
        if (seen.has(item.literal)) {
            if (item.categoryId) alternatives.push(item)
            continue
        }
        seen.add(item.literal)
        matches.push(item)
        if (matches.length === 12) break
    }
    return matches.concat(alternatives).slice(0, 12)
}
