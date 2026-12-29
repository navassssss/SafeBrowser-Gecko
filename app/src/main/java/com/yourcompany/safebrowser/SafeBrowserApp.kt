package com.yourcompany.safebrowser

import android.app.Application
import android.os.Build
import android.util.Log
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.StorageController

class SafeBrowserApp : Application() {

    companion object {
        private const val TAG = "SafeBrowserApp"
    }

    private fun createGeckoRuntime(): GeckoRuntime {
        val prefs = getSharedPreferences("BlocklistCache", android.content.Context.MODE_PRIVATE)
        val dnsFilter = prefs.getString("cached_dns_filter", "family") ?: "family"
        
        // TRR_MODE_ONLY always enforced
        val mode = org.mozilla.geckoview.GeckoRuntimeSettings.TRR_MODE_ONLY
        val uri = when (dnsFilter) {
            "adult" -> "https://doh.cleanbrowsing.org/doh/adult-filter/"
            "cloudflare" -> "https://family.cloudflare-dns.com/dns-query"
            else -> "https://doh.cleanbrowsing.org/doh/family-filter"
        }
        
        val builder = org.mozilla.geckoview.GeckoRuntimeSettings.Builder()
            .aboutConfigEnabled(false)
            .trustedRecursiveResolverMode(mode)
            .trustedRecursiveResolverUri(uri)
            
        return GeckoRuntime.create(this, builder.build())
    }

    /** Apply administrator changes to the running engine, not just next launch. */
    fun applyDnsFilter(filter: String) {
        val settings = geckoRuntime.settings
        settings.setTrustedRecursiveResolverExcludedDomains(emptyList())
        val uri = when (filter) {
            "adult" -> "https://doh.cleanbrowsing.org/doh/adult-filter/"
            "cloudflare" -> "https://family.cloudflare-dns.com/dns-query"
            else -> "https://doh.cleanbrowsing.org/doh/family-filter"
        }
        settings.setTrustedRecursiveResolverUri(uri)
        settings.setTrustedRecursiveResolverMode(org.mozilla.geckoview.GeckoRuntimeSettings.TRR_MODE_ONLY)
    }

    private var _geckoRuntime: GeckoRuntime? = null
    val geckoRuntime: GeckoRuntime
        get() = _geckoRuntime ?: synchronized(this) {
            _geckoRuntime ?: createGeckoRuntime().also { _geckoRuntime = it }
        }

    override fun onCreate() {
        super.onCreate()
        
        val processName = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            Application.getProcessName()
        } else {
            packageName
        }

        if (processName == packageName) {
            Log.d(TAG, "Initializing main process")
            _geckoRuntime = createGeckoRuntime()
        } else {
            Log.d(TAG, "Child process started: $processName")
        }
    }

    /**
     * Clears strictly session-based data and history.
     * Preserves: BlocklistCache, DomainTracker, DownloadStore, and HTTP/image caches.
     */
    fun clearBrowsingData() {
        Log.i(TAG, "Clearing session and history data...")
        try {
            // Startup session reset; explicit Logout below performs the complete wipe.
            _geckoRuntime?.storageController?.clearData(
                StorageController.ClearFlags.COOKIES or
                StorageController.ClearFlags.DOM_STORAGES or
                StorageController.ClearFlags.AUTH_SESSIONS or
                StorageController.ClearFlags.SITE_DATA
            )
        } catch (e: Exception) {
            Log.e(TAG, "Failed clearing GeckoView session data", e)
        }

        // Wipe UI state and preferences that shouldn't persist
        getSharedPreferences("SafeBrowserPrefs", MODE_PRIVATE).edit().clear().apply()

        // Clear in-memory history manager
        SessionHistoryManager.clear()
    }

    /**
     * Clears only the HTTP response and image caches.
     * Safe to call unconditionally on launch — must be called before any session opens.
     */
    fun clearCaches() {
        try {
            _geckoRuntime?.storageController?.clearData(
                StorageController.ClearFlags.NETWORK_CACHE or
                StorageController.ClearFlags.IMAGE_CACHE
            )
            Log.d(TAG, "Gecko HTTP and image caches cleared")
        } catch (e: Exception) {
            Log.e(TAG, "Failed clearing Gecko caches", e)
        }
    }

    val logoutPending: Boolean
        get() = getSharedPreferences("LogoutState", MODE_PRIVATE).getBoolean("pending", false)

    fun markLogoutPending() {
        check(getSharedPreferences("LogoutState", MODE_PRIVATE).edit().putBoolean("pending", true).commit())
    }

    /** Call after closing all sessions. Never close the task before this result completes. */
    fun clearAllWebDataForLogout(): org.mozilla.geckoview.GeckoResult<Void> =
        geckoRuntime.storageController.clearData(StorageController.ClearFlags.ALL)

    /** Runs off the UI thread, after Gecko has confirmed its wipe and app writers have stopped. */
    fun clearLocalDataForLogout() {
        val downloads = DownloadStore(this).getAll()
        val manager = getSystemService(android.content.Context.DOWNLOAD_SERVICE) as android.app.DownloadManager
        for (download in downloads) {
            manager.query(android.app.DownloadManager.Query().setFilterById(download.downloadId))?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val status = cursor.getInt(cursor.getColumnIndexOrThrow(android.app.DownloadManager.COLUMN_STATUS))
                    if (status != android.app.DownloadManager.STATUS_SUCCESSFUL) manager.remove(download.downloadId)
                }
            }
        }
        for (name in listOf("SafeBrowserPrefs", "DownloadStore", "DomainTracker")) {
            check(getSharedPreferences(name, MODE_PRIVATE).edit().clear().commit()) { "Could not clear $name" }
        }
        SessionHistoryManager.clear()
        // Only app-owned cache roots. Never recursively delete the running Gecko profile
        // or public Downloads/Documents directories.
        for (root in listOfNotNull(cacheDir, codeCacheDir, externalCacheDir)) {
            LogoutCacheCleaner.clear(root)
        }
        check(getSharedPreferences("LogoutState", MODE_PRIVATE).edit().clear().commit())
    }

}
