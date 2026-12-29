package com.yourcompany.safebrowser

import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoView
import android.graphics.Bitmap
import android.graphics.Color

data class TabData(
    val id: Int,
    var url: String = "https://www.google.com",
    var title: String = "New Tab",
    var favicon: Bitmap? = null,
    var session: GeckoSession? = null,
    var isLoading: Boolean = false,
    var progress: Int = 0,
    var themeColor: Int = Color.parseColor("#FFFFFF"),
    var needsReload: Boolean = false,
    var intendedUrl: String? = null,
    var canGoBack: Boolean = false,
    var canGoForward: Boolean = false,
    var scrollY: Int = 0,
    var lastFaviconHost: String? = null,
    var mediaSession: org.mozilla.geckoview.MediaSession? = null,
    var lastAuditedUrl: String? = null,
    var isLocked: Boolean = false
)
