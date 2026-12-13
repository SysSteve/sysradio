package de.syssteve.sysradio.media

import android.app.UiModeManager
import android.content.Context
import android.content.res.Configuration

/** Television or Fire TV device (reported to the web view as `tv`). */
fun isTelevision(context: Context): Boolean {
    val ui = context.getSystemService(Context.UI_MODE_SERVICE) as UiModeManager
    return ui.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION ||
        context.packageManager.hasSystemFeature("amazon.hardware.fire_tv")
}
