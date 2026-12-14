package de.syssteve.sysradio

import android.content.res.Configuration
import android.os.Bundle
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.content.ContextCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    applySystemBars()
    super.onCreate(savedInstanceState)
    onBackPressedDispatcher.addCallback(this, backToBackground)
  }

  /**
   * Back that nobody takes: to the home screen, like the page's own Back on the start level,
   * never finishing the activity (the radio and the process live on). Callbacks added later go
   * first, so the media plugin's (it hands Back to the page in every activity) and the web view's
   * history (WryActivity) come before this one; it only answers while no page listens, e.g. while
   * the page is still loading. Without it the system would finish the activity.
   */
  private val backToBackground = object : OnBackPressedCallback(true) {
    override fun handleOnBackPressed() {
      moveTaskToBack(true)
    }
  }

  /**
   * Until the page paints, the web view shows the player's dark hero colour instead of white
   * (the page keeps it while it starts, see public/boot.js), so the light status bar icons stay
   * readable and the start does not flash.
   */
  override fun onWebViewCreate(webView: WebView) {
    webView.setBackgroundColor(ContextCompat.getColor(this, R.color.boot_background))
    // TV: a remote has no touch to give the page the focus, so the web view takes it itself;
    // otherwise the D-pad keys never reach the page.
    webView.isFocusable = true
    webView.isFocusableInTouchMode = true
    webView.requestFocus()
    this.webView = webView
  }

  /** Back from another window (keyboard, settings): the page keeps the remote's keys. */
  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    val view = webView ?: return
    if (hasFocus && !view.hasFocus()) view.requestFocus()
  }

  private var webView: WebView? = null

  /** The manifest handles uiMode in place, so a theme switch lands here instead of a restart. */
  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    applySystemBars()
  }

  /**
   * Edge-to-edge. The sleeve (player surface) sits under the status bar and the station list
   * under the navigation bar; both follow the system theme, so both bars get dark icons in light
   * mode and light icons in dark mode.
   */
  private fun applySystemBars() {
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.auto(
        android.graphics.Color.TRANSPARENT,
        android.graphics.Color.TRANSPARENT,
      ),
      navigationBarStyle = SystemBarStyle.auto(
        ContextCompat.getColor(this, R.color.nav_scrim_light),
        ContextCompat.getColor(this, R.color.nav_scrim_dark),
      ),
    )
  }
}
