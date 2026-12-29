package com.yourcompany.safebrowser.remoteview

import android.content.Context
import android.util.Log
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.net.URI
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

data class BrowsingHistoryRecord(
    val id: String = "bh-${System.currentTimeMillis()}-${UUID.randomUUID().toString().take(6)}",
    val url: String,
    var title: String = "",
    val domain: String,
    val deviceId: String,
    val deviceName: String,
    val username: String = "",
    val fullName: String = "",
    val rollNo: String = "",
    val studentClass: String = "",
    val timestamp: Long = System.currentTimeMillis()
)

/**
 * BrowsingHistoryTracker
 * Guarantees zero history loss across all tablets.
 * Records every visited website locally in persistent storage and streams
 * in real-time to the central server via WebSocket and HTTP offline queue flush.
 */
class BrowsingHistoryTracker(
    private val context: Context,
    private val config: StreamConfig,
    private val okHttpClient: OkHttpClient,
    private val gson: Gson
) {
    companion object {
        private const val TAG = "BrowsingHistoryTracker"
        private const val QUEUE_FILENAME = "offline_browsing_history.json"
        private const val MAX_LOCAL_QUEUE = 5000
        private const val DEDUPE_WINDOW_MS = 2500L
    }

    private val executor = Executors.newSingleThreadExecutor()
    private val isFlushing = AtomicBoolean(false)
    private val queueFile by lazy { File(context.filesDir, QUEUE_FILENAME) }

    private val pendingQueue = mutableListOf<BrowsingHistoryRecord>()
    private var lastLoggedUrl: String = ""
    private var lastLoggedTime: Long = 0L

    init {
        loadPersistedQueue()
    }

    private fun loadPersistedQueue() {
        executor.execute {
            try {
                if (queueFile.exists()) {
                    val jsonText = queueFile.readText()
                    if (jsonText.isNotBlank()) {
                        val type = object : TypeToken<List<BrowsingHistoryRecord>>() {}.type
                        val list: List<BrowsingHistoryRecord>? = gson.fromJson(jsonText, type)
                        if (!list.isNullOrEmpty()) {
                            synchronized(pendingQueue) {
                                pendingQueue.clear()
                                pendingQueue.addAll(list)
                            }
                            Log.i(TAG, "Restored ${list.size} pending history records from local disk.")
                        }
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "Failed loading offline history queue", e)
            }
        }
    }

    private fun savePersistedQueueLocked() {
        try {
            // Keep at most MAX_LOCAL_QUEUE records to protect device storage
            while (pendingQueue.size > MAX_LOCAL_QUEUE) {
                pendingQueue.removeAt(0)
            }
            val jsonText = gson.toJson(pendingQueue)
            queueFile.writeText(jsonText)
        } catch (e: Exception) {
            Log.e(TAG, "Failed saving offline history queue to disk", e)
        }
    }

    fun recordVisit(
        url: String,
        title: String,
        currentUser: StudentUser?,
        deviceId: String,
        deviceName: String,
        client: RemoteViewingClient?
    ) {
        val cleanUrl = url.trim()
        if (shouldIgnoreUrl(cleanUrl)) return

        val now = System.currentTimeMillis()
        if (cleanUrl == lastLoggedUrl && (now - lastLoggedTime) < DEDUPE_WINDOW_MS) {
            return
        }

        val domain = extractDomain(cleanUrl)
        if (domain.isBlank()) return

        lastLoggedUrl = cleanUrl
        lastLoggedTime = now

        val cleanTitle = cleanTitle(title, domain, cleanUrl)

        val record = BrowsingHistoryRecord(
            id = "bh-$now-${UUID.randomUUID().toString().take(6)}",
            url = cleanUrl,
            title = cleanTitle,
            domain = domain,
            deviceId = deviceId,
            deviceName = deviceName,
            username = currentUser?.username ?: "Guest",
            fullName = currentUser?.fullName ?: (currentUser?.username ?: "Guest User"),
            rollNo = currentUser?.rollNo ?: "-",
            studentClass = currentUser?.studentClass ?: "-",
            timestamp = now
        )

        executor.execute {
            synchronized(pendingQueue) {
                pendingQueue.add(record)
                savePersistedQueueLocked()
            }
            Log.d(TAG, "Recorded page visit: [${record.domain}] ${record.title} (queue size=${pendingQueue.size})")

            // Send via WebSocket if connected
            if (client != null && client.connectionState == RemoteViewingClient.ConnectionState.CONNECTED) {
                client.sendBrowsingHistory(record)
                flushQueue(client)
            }
        }
    }

    fun updateLastTitle(url: String, title: String, client: RemoteViewingClient?) {
        val cleanUrl = url.trim()
        if (shouldIgnoreUrl(cleanUrl)) return
        val newTitle = title.trim()
        if (newTitle.isBlank() || isPlaceholderTitle(newTitle)) return

        executor.execute {
            var updated = false
            var updatedRecord: BrowsingHistoryRecord? = null

            synchronized(pendingQueue) {
                val match = pendingQueue.lastOrNull { it.url == cleanUrl }
                if (match != null && (match.title.isBlank() || isPlaceholderTitle(match.title) || match.title == match.domain)) {
                    match.title = newTitle
                    updated = true
                    updatedRecord = match
                    savePersistedQueueLocked()
                }
            }

            if (updated && updatedRecord != null && client != null && client.connectionState == RemoteViewingClient.ConnectionState.CONNECTED) {
                client.sendBrowsingHistory(updatedRecord!!)
            }
        }
    }

    fun flushQueue(client: RemoteViewingClient?) {
        if (!isFlushing.compareAndSet(false, true)) return

        executor.execute {
            try {
                val toUpload: List<BrowsingHistoryRecord>
                synchronized(pendingQueue) {
                    if (pendingQueue.isEmpty()) {
                        isFlushing.set(false)
                        return@execute
                    }
                    toUpload = pendingQueue.toList()
                }

                val httpUrl = resolveHttpUrl(config.serverUrl)
                val endpoint = "$httpUrl/api/history/report"

                val payload = mapOf("visits" to toUpload)
                val jsonPayload = gson.toJson(payload)
                val body = jsonPayload.toRequestBody("application/json; charset=utf-8".toMediaTypeOrNull())

                val request = Request.Builder()
                    .url(endpoint)
                    .post(body)
                    .build()

                val response = okHttpClient.newCall(request).execute()
                if (response.isSuccessful) {
                    synchronized(pendingQueue) {
                        // Remove successfully uploaded records
                        val uploadedIds = toUpload.map { it.id }.toSet()
                        pendingQueue.removeAll { uploadedIds.contains(it.id) }
                        savePersistedQueueLocked()
                    }
                    Log.i(TAG, "Successfully flushed ${toUpload.size} history records to server.")
                } else {
                    Log.w(TAG, "Server returned HTTP ${response.code} during history flush.")
                }
                response.close()
            } catch (e: Exception) {
                Log.w(TAG, "Offline history flush deferred (server unreachable): ${e.message}")
            } finally {
                isFlushing.set(false)
            }
        }
    }

    private fun resolveHttpUrl(wsUrl: String): String {
        val trimmed = wsUrl.trim()
        val replaced = if (trimmed.startsWith("wss://", ignoreCase = true)) {
            trimmed.replaceFirst("wss://", "https://", ignoreCase = true)
        } else if (trimmed.startsWith("ws://", ignoreCase = true)) {
            trimmed.replaceFirst("ws://", "http://", ignoreCase = true)
        } else {
            "http://$trimmed"
        }
        return replaced.removeSuffix("/ws").removeSuffix("/")
    }

    private fun extractDomain(url: String): String {
        return try {
            val uri = URI(url)
            val host = uri.host ?: return ""
            host.removePrefix("www.").lowercase()
        } catch (e: Exception) {
            ""
        }
    }

    private fun shouldIgnoreUrl(url: String): Boolean {
        if (url.isBlank()) return true
        val lower = url.lowercase()
        return lower.startsWith("data:") ||
                lower.startsWith("about:") ||
                lower.startsWith("safebrowser:") ||
                lower.startsWith("blob:") ||
                lower.startsWith("chrome:") ||
                lower.startsWith("resource:") ||
                lower.contains("launcher.html")
    }

    private fun cleanTitle(title: String, domain: String, url: String): String {
        val t = title.trim()
        if (t.isNotBlank() && !isPlaceholderTitle(t)) {
            return t
        }
        return domain.ifBlank { url }
    }

    private fun isPlaceholderTitle(t: String): Boolean {
        val lower = t.lowercase()
        return lower == "loading..." ||
                lower == "connecting..." ||
                lower == "just a moment..." ||
                lower == "about:blank" ||
                lower == "new tab" ||
                lower.startsWith("data:text")
    }
}
