package de.syssteve.sysradio.media

/**
 * Next and previous station in the queue. The rule is the one of `neighbourFavorite` in
 * `src/lib/library.ts`; `plugins/media/fixtures/neighbour.json` pins both implementations.
 */
object Neighbour {
    fun id(ids: List<String>, currentId: String?, delta: Int): String? {
        if (ids.isEmpty()) return null
        val index = ids.indexOfFirst { it == currentId }
        // Unknown or no current station: start at the first (next) or last (previous) entry.
        if (index < 0) return if (delta > 0) ids.first() else ids.last()
        return ids[Math.floorMod(index + delta, ids.size)]
    }
}
