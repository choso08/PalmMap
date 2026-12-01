package expo.modules.palmmapvoice

import android.content.Context
import android.os.Build
import android.view.View
import android.view.WindowManager
import android.view.inspector.WindowInspector
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Keeps a screen out of screenshots, screen recordings and the recent-apps
 * thumbnail (FLAG_SECURE) while it shows something private: what the app
 * learnt about the person's movements (author, 1 December 2026: "bulletproof").
 *
 * The flag is a window's, and React Native's `Modal` is a window of its own
 * (a Dialog) that only copies the activity's flag when it is created. Settings
 * is such a Modal, already open when its private part appears, so the flag is
 * set on the activity **and** on every window of this app that is open
 * (`WindowInspector`, Android 10+; before it, the activity only, and the next
 * Modal opened copies it).
 */
class ScreenGuardModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PalmMapScreenGuard")

    Function("setSecure") { on: Boolean ->
      val activity = appContext.currentActivity ?: return@Function false
      activity.runOnUiThread {
        try {
          if (on) {
            activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
          } else {
            activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
          }
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            for (view in WindowInspector.getGlobalWindowViews()) {
              apply(view, on)
            }
          }
        } catch (e: Exception) {
          // A window that went away in between: nothing to protect there.
        }
      }
      true
    }
  }

  private fun apply(view: View, on: Boolean) {
    val params = view.layoutParams as? WindowManager.LayoutParams ?: return
    if (!view.isAttachedToWindow) {
      return
    }
    val has = (params.flags and WindowManager.LayoutParams.FLAG_SECURE) != 0
    if (has == on) {
      return
    }
    params.flags = if (on) {
      params.flags or WindowManager.LayoutParams.FLAG_SECURE
    } else {
      params.flags and WindowManager.LayoutParams.FLAG_SECURE.inv()
    }
    val manager = view.context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager ?: return
    try {
      manager.updateViewLayout(view, params)
    } catch (e: Exception) {
      // Not ours to update (or gone): leave it.
    }
  }
}
