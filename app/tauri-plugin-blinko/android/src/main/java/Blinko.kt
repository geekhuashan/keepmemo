package com.plugin.blinko

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import androidx.core.view.WindowCompat
import android.content.Context

class Blinko {
    fun setcolor(hex: String, activity: Activity) {
        val color = Color.parseColor(hex)
        val useLightAppearance = isColorLight(color)
        activity.window.statusBarColor = color
        // Older Android releases only have white navigation icons.
        activity.window.navigationBarColor =
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O && useLightAppearance) Color.BLACK else color
        saveThemePreference(activity, !useLightAppearance, hex)

        val controller = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
        controller.isAppearanceLightStatusBars = useLightAppearance
        controller.isAppearanceLightNavigationBars = useLightAppearance
    }

    private fun isColorLight(color: Int): Boolean {
        val red = Color.red(color)
        val green = Color.green(color)
        val blue = Color.blue(color)
        val brightness = (0.299 * red + 0.587 * green + 0.114 * blue) / 255
        return brightness > 0.5
    }

    private fun saveThemePreference(activity: Activity, isDarkMode: Boolean, hexColor: String) {
        try {
            val sharedPref = activity.getSharedPreferences("blinko_theme", Context.MODE_PRIVATE)
            with(sharedPref.edit()) {
                putBoolean("dark_mode", isDarkMode)
                putString("last_color", hexColor)
                apply()
            }
            Log.i("Blinko", "Theme preference saved: isDark=$isDarkMode, color=$hexColor")
        } catch (e: Exception) {
            Log.e("Blinko", "Error saving theme preference: ${e.message}")
        }
    }

    fun getSavedTheme(activity: Activity): Map<String, Any> {
        return try {
            val sharedPref = activity.getSharedPreferences("blinko_theme", Context.MODE_PRIVATE)
            val isDarkMode = sharedPref.getBoolean("dark_mode", false)
            val lastColor = sharedPref.getString("last_color", "#FFFFFF") ?: "#FFFFFF"

            mapOf(
                "isDarkMode" to isDarkMode,
                "lastColor" to lastColor
            )
        } catch (e: Exception) {
            Log.e("Blinko", "Error getting saved theme: ${e.message}")
            mapOf(
                "isDarkMode" to false,
                "lastColor" to "#FFFFFF"
            )
        }
    }

    fun applyStartupTheme(activity: Activity) {
        try {
            val savedTheme = getSavedTheme(activity)
            val lastColor = savedTheme["lastColor"] as String
            setcolor(lastColor, activity)
            Log.i("Blinko", "Startup theme applied: $lastColor")
        } catch (e: Exception) {
            Log.e("Blinko", "Error applying startup theme: ${e.message}")
        }
    }

    fun openAppSettings(activity: Activity) {
        try {
            // Try to open app-specific settings
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
            val uri = Uri.fromParts("package", activity.packageName, null)
            intent.data = uri
            activity.startActivity(intent)
        } catch (e: Exception) {
            // Fallback to general settings if specific app settings fail
            try {
                val intent = Intent(Settings.ACTION_SETTINGS)
                activity.startActivity(intent)
            } catch (fallbackException: Exception) {
                Log.e("Blinko", "Failed to open settings: ${fallbackException.message}")
            }
        }
    }
}
