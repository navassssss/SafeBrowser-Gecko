package com.yourcompany.safebrowser.remoteview

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.google.gson.Gson
import com.google.gson.JsonObject
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString.Companion.toByteString
import java.nio.ByteBuffer
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

data class StudentUser(
    val id: String = "",
    val username: String = "",
    val fullName: String = "",
    val rollNo: String = "",
    val studentClass: String = "",
    val token: String = ""
)

class RemoteViewingClient(
    private val context: Context,
    val identityManager: DeviceIdentityManager,
    val config: StreamConfig,
    private val statusListener: StatusListener? = null,
    private val commandListener: CommandListener? = null
) {
    enum class ConnectionState {
        DISCONNECTED,
        CONNECTING,
        CONNECTED,
        ERROR
    }

    interface StatusListener {
        fun onConnectionStateChanged(state: ConnectionState, message: String?)
    }

    interface CommandListener {
        fun onLockScreen(message: String?)
        fun onUnlockScreen()
        fun onShowMessage(title: String?, message: String)
        fun onOpenTab(url: String)
        fun onCloseActiveTab()
        fun onPowerModeChanged(mode: String, fps: Int? = null)
        fun onForceLogout(reason: String)
        fun onAccountSuspended(reason: String)
        fun onAiViolationEnforced(category: String, url: String, reason: String, fineAmount: String)
        fun onLockTab()
        fun onUnlockTab()
        fun onLockAllTabs()
        fun onUnlockAllTabs()
        fun onCheckAppUpdate()
    }

    companion object {
        private const val TAG = "RemoteViewingClient"
        private const val FRAME_MAGIC_BYTE: Byte = 0x01
        private const val MAX_WEBSOCKET_QUEUE_BYTES = 256 * 1024L // 256 KB buffer limit
        private const val HEARTBEAT_INTERVAL_MS = 5000L
    }

    private val gson = Gson()
    private val mainHandler = Handler(Looper.getMainLooper())

    private var okHttpClient: OkHttpClient = OkHttpClient.Builder()
        .pingInterval(10, TimeUnit.SECONDS)
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()

    val offlineQueueManager = OfflineAuditQueueManager(context, config, okHttpClient, gson)
    val browsingHistoryTracker = BrowsingHistoryTracker(context, config, okHttpClient, gson)

    private var webSocket: WebSocket? = null
    var connectionState: ConnectionState = ConnectionState.DISCONNECTED
        private set

    private val isStarted = AtomicBoolean(false)
    private var reconnectAttempts = 0
    private val reconnectRunnable = Runnable { connectInternal() }

    private var activeTabUrl: String = ""
    private var activeTabTitle: String = ""
    private var isLocked: Boolean = context.getSharedPreferences("SafeBrowserPrefs", Context.MODE_PRIVATE).getBoolean("is_device_locked", false)
    var isTabLocked: Boolean = false
        private set
    var isAllTabsLocked: Boolean = false
        private set
    var lockedTabsCount: Int = 0
        private set

    var currentUser: StudentUser? = null
        private set

    val legalizedDomains = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()

    fun isUrlLegalized(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        val clean = url.lowercase().trim()
        for (domain in legalizedDomains) {
            val d = domain.lowercase().trim()
            if (d.isNotEmpty() && clean.contains(d)) {
                return true
            }
        }
        return false
    }

    private fun fetchInitialWhitelist() {
        val httpUrl = "${config.getHttpBaseUrl()}/api/whitelist"
        val request = Request.Builder().url(httpUrl).get().build()
        okHttpClient.newCall(request).enqueue(object : okhttp3.Callback {
            override fun onFailure(call: okhttp3.Call, e: java.io.IOException) {
                Log.d(TAG, "Initial whitelist fetch failed (will sync via WS): ${e.message}")
            }
            override fun onResponse(call: okhttp3.Call, response: Response) {
                if (response.isSuccessful) {
                    val respStr = response.body?.string().orEmpty()
                    try {
                        val json = gson.fromJson(respStr, JsonObject::class.java)
                        val arr = json?.getAsJsonArray("whitelist")
                        legalizedDomains.clear()
                        arr?.forEach { el ->
                            val obj = el.asJsonObject
                            val d = obj?.get("domain")?.asString?.trim()
                            if (!d.isNullOrEmpty()) legalizedDomains.add(d)
                        }
                        Log.i(TAG, "Synchronized ${legalizedDomains.size} legalized domains from server HTTP API")
                    } catch (e: Exception) {
                        Log.w(TAG, "Error parsing whitelist: ${e.message}")
                    }
                }
            }
        })
    }

    fun setCurrentUser(user: StudentUser?) {
        currentUser = user
        if (connectionState == ConnectionState.CONNECTED) {
            sendRegistration()
        }
    }

    private val heartbeatRunnable = object : Runnable {
        override fun run() {
            if (connectionState == ConnectionState.CONNECTED) {
                sendHeartbeat()
                mainHandler.postDelayed(this, HEARTBEAT_INTERVAL_MS)
            }
        }
    }

    fun start() {
        if (isStarted.getAndSet(true)) return
        Log.i(TAG, "Starting RemoteViewingClient...")
        reconnectAttempts = 0
        fetchInitialWhitelist()
        connectInternal()
    }

    fun stop() {
        if (!isStarted.getAndSet(false)) return
        Log.i(TAG, "Stopping RemoteViewingClient...")
        mainHandler.removeCallbacks(reconnectRunnable)
        mainHandler.removeCallbacks(heartbeatRunnable)
        disconnectInternal()
    }

    fun updateActiveTab(url: String, title: String) {
        activeTabUrl = url
        activeTabTitle = title
    }

    fun sendBrowsingHistory(record: BrowsingHistoryRecord) {
        if (connectionState == ConnectionState.CONNECTED && webSocket != null) {
            val payload = JsonObject().apply {
                addProperty("type", "page_visited")
                add("record", gson.toJsonTree(record))
            }
            webSocket?.send(payload.toString())
        }
    }

    fun recordBrowsingHistory(url: String, title: String) {
        updateActiveTab(url, title)
        browsingHistoryTracker.recordVisit(
            url = url,
            title = title,
            currentUser = currentUser,
            deviceId = identityManager.deviceId,
            deviceName = identityManager.tabletName,
            client = this
        )
    }

    fun updateBrowsingHistoryTitle(url: String, title: String) {
        activeTabTitle = title
        browsingHistoryTracker.updateLastTitle(url, title, this)
    }

    fun setLockedState(locked: Boolean) {
        isLocked = locked
        if (connectionState == ConnectionState.CONNECTED) {
            sendHeartbeat()
        }
    }

    fun setTabLockState(isCurrentLocked: Boolean, isAllLocked: Boolean, lockedCount: Int) {
        isTabLocked = isCurrentLocked
        isAllTabsLocked = isAllLocked
        lockedTabsCount = lockedCount
        if (connectionState == ConnectionState.CONNECTED) {
            sendHeartbeat()
        }
    }

    fun updateServerUrl(url: String) {
        val trimmed = url.trim()
        if (trimmed.isNotEmpty() && trimmed != config.serverUrl) {
            config.serverUrl = trimmed
            config.saveToPreferences(context)
            Log.i(TAG, "Server URL updated to: $trimmed. Reconnecting...")
            mainHandler.post {
                stop()
                start()
            }
        }
    }

    private fun updateState(newState: ConnectionState, message: String? = null) {
        connectionState = newState
        mainHandler.post {
            statusListener?.onConnectionStateChanged(newState, message)
        }
    }

    @Synchronized
    private fun connectInternal() {
        if (!isStarted.get() || !config.isEnabled) return

        disconnectInternal()
        updateState(ConnectionState.CONNECTING, "Connecting to ${config.serverUrl}")

        try {
            val request = Request.Builder()
                .url(config.serverUrl)
                .build()

            webSocket = okHttpClient.newWebSocket(request, object : WebSocketListener() {
                override fun onOpen(ws: WebSocket, response: Response) {
                    Log.i(TAG, "WebSocket connected successfully to ${config.serverUrl}")
                    reconnectAttempts = 0
                    config.saveToPreferences(context)
                    updateState(ConnectionState.CONNECTED, "Connected")

                    // Send initial tablet registration
                    sendRegistration()

                    // Start heartbeats
                    mainHandler.removeCallbacks(heartbeatRunnable)
                    mainHandler.post(heartbeatRunnable)

                    // Flush any audit snapshots queued while offline
                    offlineQueueManager.flushQueue { category, targetUrl, reason, fineAmount ->
                        mainHandler.post {
                            commandListener?.onAiViolationEnforced(category, targetUrl, reason, fineAmount)
                        }
                    }

                    // Flush any browsing history records queued while offline
                    browsingHistoryTracker.flushQueue(this@RemoteViewingClient)
                }

                override fun onMessage(ws: WebSocket, text: String) {
                    handleServerMessage(text)
                }

                override fun onClosing(ws: WebSocket, code: Int, reason: String) {
                    Log.i(TAG, "WebSocket closing: $code / $reason")
                    ws.close(1000, null)
                }

                override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                    Log.i(TAG, "WebSocket closed: $code / $reason")
                    updateState(ConnectionState.DISCONNECTED, "Disconnected ($reason)")
                    scheduleReconnect()
                }

                override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                    Log.e(TAG, "WebSocket error: ${t.message}")
                    updateState(ConnectionState.ERROR, t.message ?: "Connection error")
                    scheduleReconnect()
                }
            })
        } catch (e: Exception) {
            Log.e(TAG, "Failed creating WebSocket connection", e)
            updateState(ConnectionState.ERROR, e.message)
            scheduleReconnect()
        }
    }

    @Synchronized
    private fun disconnectInternal() {
        mainHandler.removeCallbacks(heartbeatRunnable)
        try {
            webSocket?.close(1000, "App closed")
        } catch (ignored: Exception) {}
        webSocket = null
        if (connectionState != ConnectionState.DISCONNECTED) {
            updateState(ConnectionState.DISCONNECTED, "Disconnected")
        }
    }

    private fun getCandidateUrls(): List<String> {
        return listOf(
            config.serverUrl,
            "ws://10.0.2.2:${StreamConfig.STREAM_PORT}/ws",
            "ws://127.0.0.1:${StreamConfig.STREAM_PORT}/ws",
            "ws://192.168.1.200:${StreamConfig.STREAM_PORT}/ws"
        ).distinct()
    }

    private fun scheduleReconnect() {
        if (!isStarted.get() || !config.isEnabled) return

        mainHandler.removeCallbacks(reconnectRunnable)
        reconnectAttempts++

        val candidates = getCandidateUrls()
        val nextUrl = candidates[reconnectAttempts % candidates.size]
        config.serverUrl = nextUrl

        val delayMs = when {
            reconnectAttempts <= 1 -> 1500L
            reconnectAttempts <= 3 -> 3000L
            reconnectAttempts <= 6 -> 5000L
            else -> 10000L
        }

        Log.d(TAG, "Scheduling reconnect attempt #$reconnectAttempts (target: $nextUrl) in ${delayMs}ms")
        mainHandler.postDelayed(reconnectRunnable, delayMs)
    }

    private fun sendRegistration() {
        val payload = JsonObject().apply {
            addProperty("type", "register")
            addProperty("role", "tablet")
            addProperty("deviceId", identityManager.deviceId)
            addProperty("name", identityManager.tabletName)
            addProperty("model", identityManager.deviceModel)
            addProperty("os", identityManager.osVersion)
            addProperty("ip", identityManager.getLocalIpAddress())
            addProperty("battery", identityManager.getBatteryPercent())
            addProperty("charging", identityManager.isBatteryCharging())
            addProperty("targetWidth", config.targetWidth)
            addProperty("fps", config.targetFps)
            addProperty("quality", config.jpegQuality)
            addProperty("activeUrl", activeTabUrl)
            addProperty("activeTitle", activeTabTitle)
            addProperty("isLocked", isLocked)
            addProperty("isTabLocked", isTabLocked)
            addProperty("isAllTabsLocked", isAllTabsLocked)
            addProperty("lockedTabsCount", lockedTabsCount)
            currentUser?.let { user ->
                val userObj = JsonObject().apply {
                    addProperty("username", user.username)
                    addProperty("fullName", user.fullName)
                    addProperty("rollNo", user.rollNo)
                    addProperty("studentClass", user.studentClass)
                }
                add("currentUser", userObj)
            }
        }
        webSocket?.send(payload.toString())
    }

    private fun sendHeartbeat() {
        val payload = JsonObject().apply {
            addProperty("type", "heartbeat")
            addProperty("deviceId", identityManager.deviceId)
            addProperty("battery", identityManager.getBatteryPercent())
            addProperty("charging", identityManager.isBatteryCharging())
            addProperty("activeUrl", activeTabUrl)
            addProperty("activeTitle", activeTabTitle)
            addProperty("isLocked", isLocked)
            addProperty("isTabLocked", isTabLocked)
            addProperty("isAllTabsLocked", isAllTabsLocked)
            addProperty("lockedTabsCount", lockedTabsCount)
            currentUser?.let { user ->
                val userObj = JsonObject().apply {
                    addProperty("username", user.username)
                    addProperty("fullName", user.fullName)
                    addProperty("rollNo", user.rollNo)
                    addProperty("studentClass", user.studentClass)
                }
                add("currentUser", userObj)
            }
            addProperty("timestamp", System.currentTimeMillis())
        }
        webSocket?.send(payload.toString())
    }

    private fun handleServerMessage(jsonText: String) {
        try {
            val json = gson.fromJson(jsonText, JsonObject::class.java) ?: return
            when (json.get("type")?.asString) {
                "rename" -> {
                    val newName = json.get("name")?.asString ?: return
                    identityManager.updateTabletName(newName)
                    Log.i(TAG, "Tablet renamed by server to: $newName")
                    sendRegistration()
                }
                "set_config" -> {
                    if (json.has("fps")) {
                        config.targetFps = json.get("fps").asInt.coerceIn(1, 30)
                    }
                    if (json.has("quality")) {
                        config.jpegQuality = json.get("quality").asInt.coerceIn(20, 100)
                    }
                    if (json.has("width")) {
                        config.targetWidth = json.get("width").asInt.coerceIn(320, 1920)
                    }
                    config.saveToPreferences(context)
                    Log.i(TAG, "Config updated by server: FPS=${config.targetFps}, Q=${config.jpegQuality}")
                    sendRegistration()
                }
                "lock_screen" -> {
                    val message = json.get("message")?.asString
                    Log.i(TAG, "Lock screen command received: $message")
                    mainHandler.post { commandListener?.onLockScreen(message) }
                }
                "unlock_screen" -> {
                    Log.i(TAG, "Unlock screen command received")
                    mainHandler.post { commandListener?.onUnlockScreen() }
                }
                "show_message" -> {
                    val title = json.get("title")?.asString
                    val message = json.get("message")?.asString ?: ""
                    Log.i(TAG, "Show message command received: $title - $message")
                    mainHandler.post { commandListener?.onShowMessage(title, message) }
                }
                "open_tab" -> {
                    val url = json.get("url")?.asString ?: "https://www.google.com"
                    Log.i(TAG, "Open tab command received: $url")
                    mainHandler.post { commandListener?.onOpenTab(url) }
                }
                "close_tab" -> {
                    Log.i(TAG, "Close active tab command received")
                    mainHandler.post { commandListener?.onCloseActiveTab() }
                }
                "lock_tab" -> {
                    Log.i(TAG, "Lock active tab command received")
                    mainHandler.post { commandListener?.onLockTab() }
                }
                "unlock_tab" -> {
                    Log.i(TAG, "Unlock active tab command received")
                    mainHandler.post { commandListener?.onUnlockTab() }
                }
                "lock_all_tabs" -> {
                    Log.i(TAG, "Lock all tabs command received")
                    mainHandler.post { commandListener?.onLockAllTabs() }
                }
                "unlock_all_tabs" -> {
                    Log.i(TAG, "Unlock all tabs command received")
                    mainHandler.post { commandListener?.onUnlockAllTabs() }
                }
                "power_mode" -> {
                    val mode = json.get("mode")?.asString ?: "standby"
                    val fps = if (json.has("fps")) json.get("fps").asInt else null
                    Log.i(TAG, "Power mode change from server: $mode (fps=$fps)")
                    mainHandler.post { commandListener?.onPowerModeChanged(mode, fps) }
                }
                "force_logout" -> {
                    val reason = json.get("reason")?.asString ?: "Session terminated remotely by administrator."
                    Log.i(TAG, "Force logout command received: $reason")
                    setCurrentUser(null)
                    mainHandler.post { commandListener?.onForceLogout(reason) }
                }
                "check_app_update" -> {
                    Log.i(TAG, "Check app update command received")
                    mainHandler.post { commandListener?.onCheckAppUpdate() }
                }
                "account_suspended" -> {
                    val reason = json.get("reason")?.asString ?: "Account suspended for laboratory policy infractions."
                    Log.i(TAG, "Account suspended command received: $reason")
                    setCurrentUser(null)
                    mainHandler.post { commandListener?.onAccountSuspended(reason) }
                }
                "ai_violation_action" -> {
                    val category = json.get("category")?.asString ?: "GAMING"
                    val targetUrl = json.get("url")?.asString ?: ""
                    val reason = json.get("reason")?.asString ?: "Unauthorized game detected by AI visual proctor."
                    val fineAmount = json.get("fineAmount")?.asString ?: "₹750"
                    Log.w(TAG, "AI violation action received: $category - $reason ($fineAmount)")
                    mainHandler.post {
                        commandListener?.onAiViolationEnforced(category, targetUrl, reason, fineAmount)
                    }
                }
                "whitelist_updated" -> {
                    val domainsArr = json.getAsJsonArray("domains")
                    legalizedDomains.clear()
                    domainsArr?.forEach { el ->
                        val d = el.asString?.trim()
                        if (!d.isNullOrEmpty()) legalizedDomains.add(d)
                    }
                    Log.i(TAG, "Synchronized ${legalizedDomains.size} legalized domains via WebSocket")
                }
                "ping" -> {
                    val pong = JsonObject().apply {
                        addProperty("type", "pong")
                        addProperty("timestamp", System.currentTimeMillis())
                    }
                    webSocket?.send(pong.toString())
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error handling server message: $jsonText", e)
        }
    }

    /**
     * Efficiently streams a captured JPEG frame over the WebSocket.
     */
    fun sendFrame(jpegBytes: ByteArray, width: Int, height: Int, timestamp: Long) {
        val ws = webSocket ?: return
        if (connectionState != ConnectionState.CONNECTED) return

        if (ws.queueSize() > MAX_WEBSOCKET_QUEUE_BYTES) {
            Log.w(TAG, "WebSocket queue full (${ws.queueSize()} bytes), dropping frame")
            return
        }

        try {
            val deviceIdBytes = identityManager.deviceId.toByteArray(Charsets.UTF_8)
            val headerSize = 1 + 2 + deviceIdBytes.size + 8 // 11 + L bytes
            val totalSize = headerSize + jpegBytes.size

            val buffer = ByteBuffer.allocate(totalSize)
            buffer.put(FRAME_MAGIC_BYTE)
            buffer.putShort(deviceIdBytes.size.toShort())
            buffer.put(deviceIdBytes)
            buffer.putLong(timestamp)
            buffer.put(jpegBytes)

            ws.send(buffer.array().toByteString(0, totalSize))
        } catch (e: Exception) {
            Log.e(TAG, "Failed sending frame over WebSocket", e)
        }
    }

    /**
     * Authenticates student credentials with the server.
     */
    fun login(username: String, password: String, callback: (Result<StudentUser>) -> Unit) {
        val httpUrl = "${config.getHttpBaseUrl()}/api/auth/login"
        val jsonPayload = JsonObject().apply {
            addProperty("username", username)
            addProperty("password", password)
            addProperty("deviceId", identityManager.deviceId)
        }

        val body = jsonPayload.toString().toRequestBody("application/json; charset=utf-8".toMediaTypeOrNull())
        val request = Request.Builder().url(httpUrl).post(body).build()

        okHttpClient.newCall(request).enqueue(object : okhttp3.Callback {
            override fun onFailure(call: okhttp3.Call, e: java.io.IOException) {
                mainHandler.post { callback(Result.failure(e)) }
            }

            override fun onResponse(call: okhttp3.Call, response: Response) {
                val respStr = response.body?.string().orEmpty()
                try {
                    val json = gson.fromJson(respStr, JsonObject::class.java)
                    if (response.isSuccessful && json.get("success")?.asBoolean == true) {
                        val token = json.get("token")?.asString ?: ""
                        val userJson = json.getAsJsonObject("user")
                        val user = StudentUser(
                            id = userJson?.get("id")?.asString ?: "",
                            username = userJson?.get("username")?.asString ?: username,
                            fullName = userJson?.get("fullName")?.asString ?: username,
                            rollNo = userJson?.get("rollNo")?.asString ?: "",
                            studentClass = userJson?.get("studentClass")?.asString
                                ?: userJson?.get("class")?.asString ?: "",
                            token = token
                        )
                        mainHandler.post {
                            setCurrentUser(user)
                            callback(Result.success(user))
                        }
                    } else {
                        val errorMsg = json?.get("error")?.asString ?: "Authentication failed (${response.code})"
                        mainHandler.post { callback(Result.failure(Exception(errorMsg))) }
                    }
                } catch (e: Exception) {
                    mainHandler.post { callback(Result.failure(e)) }
                }
            }
        })
    }

    /**
     * Clears student session locally and notifies the server.
     */
    fun logout(callback: () -> Unit) {
        val user = currentUser
        setCurrentUser(null)
        if (user != null && user.token.isNotEmpty()) {
            val httpUrl = "${config.getHttpBaseUrl()}/api/auth/logout"
            val jsonPayload = JsonObject().apply {
                addProperty("token", user.token)
                addProperty("deviceId", identityManager.deviceId)
            }
            val body = jsonPayload.toString().toRequestBody("application/json; charset=utf-8".toMediaTypeOrNull())
            val request = Request.Builder().url(httpUrl).post(body).build()
            okHttpClient.newCall(request).enqueue(object : okhttp3.Callback {
                override fun onFailure(call: okhttp3.Call, e: java.io.IOException) {}
                override fun onResponse(call: okhttp3.Call, response: Response) {}
            })
        }
        mainHandler.post { callback() }
    }

    /**
     * Uploads a 10-second post-load visual audit snapshot to the server.
     */
    fun uploadAuditSnapshot(url: String, pageTitle: String, jpegBytes: ByteArray) {
        if (isUrlLegalized(url)) {
            Log.i(TAG, "Skipping uploadAuditSnapshot: destination is legalized by administrator ($url)")
            return
        }

        val user = currentUser
        val username = user?.username ?: "guest.student"
        val timestamp = System.currentTimeMillis()

        if (connectionState != ConnectionState.CONNECTED) {
            Log.i(TAG, "Server currently offline, enqueuing audit snapshot locally: $url")
            offlineQueueManager.enqueue(username, identityManager.deviceId, url, pageTitle, jpegBytes, timestamp)
            return
        }

        val httpUrl = "${config.getHttpBaseUrl()}/api/audit/snapshot"
        val base64 = android.util.Base64.encodeToString(jpegBytes, android.util.Base64.NO_WRAP)

        val jsonPayload = JsonObject().apply {
            addProperty("username", username)
            addProperty("deviceId", identityManager.deviceId)
            addProperty("url", url)
            addProperty("pageTitle", pageTitle)
            addProperty("imageBase64", base64)
            addProperty("timestamp", timestamp)
        }

        val body = jsonPayload.toString().toRequestBody("application/json; charset=utf-8".toMediaTypeOrNull())
        val request = Request.Builder().url(httpUrl).post(body).build()
        okHttpClient.newCall(request).enqueue(object : okhttp3.Callback {
            override fun onFailure(call: okhttp3.Call, e: java.io.IOException) {
                Log.w(TAG, "Failed uploading audit snapshot, enqueuing offline: ${e.message}")
                offlineQueueManager.enqueue(username, identityManager.deviceId, url, pageTitle, jpegBytes, timestamp)
            }
            override fun onResponse(call: okhttp3.Call, response: Response) {
                if (response.isSuccessful) {
                    val respStr = response.body?.string().orEmpty()
                    try {
                        val json = gson.fromJson(respStr, JsonObject::class.java)
                        if (json?.get("action")?.asString == "close_tab") {
                            val cat = json.get("category")?.asString ?: "GAMING"
                            val rsn = json.get("reason")?.asString ?: "Prohibited game detected."
                            val fine = json.get("fineAmount")?.asString ?: "₹750"
                            mainHandler.post {
                                commandListener?.onAiViolationEnforced(cat, url, rsn, fine)
                            }
                        }
                    } catch (_: Exception) {}
                    Log.d(TAG, "Audit snapshot uploaded successfully for $url")
                } else {
                    Log.w(TAG, "Server rejected snapshot (${response.code}), enqueuing for retry")
                    offlineQueueManager.enqueue(username, identityManager.deviceId, url, pageTitle, jpegBytes, timestamp)
                }
            }
        })
    }
}
