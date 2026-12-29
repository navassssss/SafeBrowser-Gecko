package com.yourcompany.safebrowser.remoteview

import android.content.Context

data class StreamConfig(
    var serverUrl: String = DEFAULT_SERVER_URL,
    var targetFps: Int = DEFAULT_FPS,
    var jpegQuality: Int = DEFAULT_JPEG_QUALITY,
    var targetWidth: Int = DEFAULT_TARGET_WIDTH,
    var useTextureView: Boolean = true // Default to true so GeckoView renders into View hierarchy for PixelCopy capture
) {
    // Screen streaming is permanently locked on for student/user safety and administration.
    val isEnabled: Boolean
        get() = true

    companion object {
        const val PREFS_NAME = "RemoteViewSettings"

        // Less-used high port to avoid conflicts with 8080/3000/5000/8000
        const val STREAM_PORT = 38840

        // Hardcoded emulator WebSocket URL (10.0.2.2 reaches host localhost in Android emulator)
        const val EMULATOR_SERVER_URL = "ws://10.0.2.2:$STREAM_PORT/ws"
        const val DEFAULT_SERVER_URL = EMULATOR_SERVER_URL

        const val DEFAULT_FPS = 1 // 1 FPS for low-power fleet grid previews (saves ~90% CPU)
        const val DEFAULT_JPEG_QUALITY = 60
        const val DEFAULT_TARGET_WIDTH = 720

        private const val KEY_SERVER_URL = "remote_view_server_url"
        private const val KEY_FPS = "remote_view_fps"
        private const val KEY_JPEG_QUALITY = "remote_view_quality"
        private const val KEY_TARGET_WIDTH = "remote_view_width"
        private const val KEY_USE_TEXTURE = "remote_view_use_texture"

        fun fromPreferences(context: Context): StreamConfig {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val savedUrl = prefs.getString(KEY_SERVER_URL, null)

            // If empty or migrated from old port, use the hardcoded emulator URL
            val effectiveUrl = if (savedUrl.isNullOrBlank() || savedUrl.contains(":8080/")) {
                DEFAULT_SERVER_URL
            } else {
                savedUrl
            }

            return StreamConfig(
                serverUrl = effectiveUrl,
                targetFps = prefs.getInt(KEY_FPS, DEFAULT_FPS).coerceIn(1, 30),
                jpegQuality = prefs.getInt(KEY_JPEG_QUALITY, DEFAULT_JPEG_QUALITY).coerceIn(20, 100),
                targetWidth = prefs.getInt(KEY_TARGET_WIDTH, DEFAULT_TARGET_WIDTH).coerceIn(320, 1920),
                useTextureView = prefs.getBoolean(KEY_USE_TEXTURE, true)
            )
        }
    }

    fun getHttpBaseUrl(): String {
        return serverUrl
            .replaceFirst("wss://", "https://")
            .replaceFirst("ws://", "http://")
            .replace("/ws", "")
            .trimEnd('/')
    }

    fun getNoticeBoardUrl(): String {
        return "${getHttpBaseUrl()}/notice-board"
    }

    fun saveToPreferences(context: Context) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putString(KEY_SERVER_URL, serverUrl)
            .putInt(KEY_FPS, targetFps)
            .putInt(KEY_JPEG_QUALITY, jpegQuality)
            .putInt(KEY_TARGET_WIDTH, targetWidth)
            .putBoolean(KEY_USE_TEXTURE, useTextureView)
            .apply()
    }
}
