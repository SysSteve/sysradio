package de.syssteve.sysradio.media

import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer

/**
 * What notification, lock screen, Bluetooth and the remote control see: a live radio. Pause
 * means disconnect, play starts live again, next and previous walk the favourites, and there
 * is nothing to seek in.
 */
class RadioPlayer(exo: ExoPlayer, private val engine: RadioEngine) : ForwardingPlayer(exo) {
    override fun getAvailableCommands(): Player.Commands = super.getAvailableCommands()
        .buildUpon()
        .addAll(
            Player.COMMAND_PLAY_PAUSE,
            Player.COMMAND_STOP,
            Player.COMMAND_SEEK_TO_NEXT,
            Player.COMMAND_SEEK_TO_PREVIOUS,
            Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
            Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
        )
        .removeAll(
            Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM,
            Player.COMMAND_SEEK_TO_DEFAULT_POSITION,
            Player.COMMAND_SEEK_BACK,
            Player.COMMAND_SEEK_FORWARD,
            Player.COMMAND_SEEK_TO_MEDIA_ITEM,
            Player.COMMAND_SET_MEDIA_ITEM,
            Player.COMMAND_CHANGE_MEDIA_ITEMS,
            Player.COMMAND_SET_SPEED_AND_PITCH,
        )
        .build()

    override fun isCommandAvailable(command: Int) = availableCommands.contains(command)

    override fun play() = engine.resume()

    override fun pause() = engine.disconnect()

    override fun stop() = engine.disconnect()

    override fun setPlayWhenReady(playWhenReady: Boolean) {
        if (playWhenReady) engine.resume() else engine.disconnect()
    }

    override fun prepare() {}

    override fun hasNextMediaItem() = true

    override fun hasPreviousMediaItem() = true

    override fun seekToNext() = engine.playNeighbour(1)

    override fun seekToNextMediaItem() = engine.playNeighbour(1)

    override fun seekToPrevious() = engine.playNeighbour(-1)

    override fun seekToPreviousMediaItem() = engine.playNeighbour(-1)
}
