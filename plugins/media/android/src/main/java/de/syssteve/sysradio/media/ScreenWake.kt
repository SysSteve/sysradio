package de.syssteve.sysradio.media

/**
 * Two independent reasons to keep the display on: the TV while a station plays, and the app
 * itself while the stage is open and playing. Each is remembered on its own and the screen is
 * released only when neither wants it, so the stage letting go never ends the TV's hold.
 * [apply] is called with the combined wish on every change (it is idempotent, so a recreated
 * activity can ask again through [refresh]).
 */
class ScreenWake(private val apply: (Boolean) -> Unit) {
    private var tvPlaying = false
    private var appWants = false

    fun tvPlaying(on: Boolean) {
        tvPlaying = on
        refresh()
    }

    fun appWants(on: Boolean) {
        appWants = on
        refresh()
    }

    fun refresh() = apply(tvPlaying || appWants)
}
