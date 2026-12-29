package com.yourcompany.safebrowser

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.content.BroadcastReceiver
import android.content.IntentFilter
import android.content.SharedPreferences
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.util.Log
import android.webkit.URLUtil
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager

import android.widget.*
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.WebExtension
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSessionSettings
import org.mozilla.geckoview.GeckoView
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.WebResponse
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.yourcompany.safebrowser.remoteview.DeviceIdentityManager
import com.yourcompany.safebrowser.remoteview.PixelCopyScreenCapturer
import com.yourcompany.safebrowser.remoteview.RemoteViewingClient
import com.yourcompany.safebrowser.remoteview.StreamConfig
import com.yourcompany.safebrowser.remoteview.StudentUser


import com.google.gson.Gson
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

class MainActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "SafeBrowser"
        private const val REMOTE_CONFIG_URL = "https://browser.proxybotkk.workers.dev/api/config"
        private const val REFRESH_INTERVAL_MS = 30 * 60 * 1000L
        private const val LOAD_WATCHDOG_MS = 20_000L
    }

    private lateinit var prefs: SharedPreferences
    private lateinit var blocklistPrefs: SharedPreferences
    private val executor = Executors.newSingleThreadExecutor()
    private val faviconExecutor = java.util.concurrent.ThreadPoolExecutor(
        1, 2, 30L, java.util.concurrent.TimeUnit.SECONDS,
        java.util.concurrent.ArrayBlockingQueue<Runnable>(16),
        java.util.concurrent.ThreadPoolExecutor.DiscardOldestPolicy()
    )
    private var shuttingDown = false
    private var preWarmRunnable: Runnable? = null
    private val handler = Handler(Looper.getMainLooper())
    private val gson = Gson()
    private var refreshRunnable: Runnable? = null
    private var loadWatchdogRunnable: Runnable? = null
    private val tabCounter = AtomicInteger(0)

    private val tabs = mutableListOf<TabData>()
    private var activeTabId: Int = -1
    private lateinit var tabContainer: HorizontalScrollView
    private lateinit var tabLayout: LinearLayout
    private lateinit var webViewContainer: FrameLayout
    private lateinit var mainGeckoView: GeckoView
    private lateinit var streamConfig: StreamConfig
    private lateinit var deviceIdentityManager: DeviceIdentityManager
    private var remoteViewingClient: RemoteViewingClient? = null
    private var pixelCopyCapturer: PixelCopyScreenCapturer? = null
    private var currentPowerMode: String = "standby"
    private var lockOverlay: FrameLayout? = null
    private var isDeviceLocked: Boolean = false
    private var isAllTabsLocked: Boolean = false
    private lateinit var lockedTabsPrefs: SharedPreferences
    private var loginOverlay: FrameLayout? = null
    private var isLoginOverlayVisible: Boolean = false
    private var auditSnapshotRunnable: Runnable? = null
    private var studentBadgeView: LinearLayout? = null
    private var studentNameText: TextView? = null
    private var logoutBtn: TextView? = null
    private lateinit var geckoRuntime: GeckoRuntime
    private var preWarmedSession: GeckoSession? = null
    private var enforcerExtension: WebExtension? = null
    private var enforcerPort: WebExtension.Port? = null
    private var policyRevision = 0
    private val mediaControls = java.util.WeakHashMap<GeckoSession, SessionMediaControl>()
    private lateinit var urlInput: EditText
    private lateinit var progressBar: ProgressBar
    private lateinit var refreshBtn: ImageView
    private lateinit var downloadPopupBar: LinearLayout
    private lateinit var downloadPopupText: TextView
    private var downloadPopupDismissRunnable: Runnable? = null
    private var isLoading = false

    private var progressAnimator: android.animation.ObjectAnimator? = null
    private var progressShowRunnable: Runnable? = null
    private lateinit var toolbar: LinearLayout
    private lateinit var addressRow: LinearLayout
    private lateinit var backBtn: ImageView
    private lateinit var forwardBtn: ImageView

    // File upload (issue 7)
    private var filePromptCallback: GeckoResult<GeckoSession.PromptDelegate.PromptResponse>? = null
    private var filePromptDelegate: GeckoSession.PromptDelegate.FilePrompt? = null
    private var fileUploadInProgress = false
    private val filePickerLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val prompt = filePromptDelegate
        val callback = filePromptCallback
        filePromptDelegate = null
        filePromptCallback = null
        if (prompt != null && callback != null) {
            val data = result.data
            val selected = data?.clipData?.let { clip ->
                (0 until clip.itemCount).map { clip.getItemAt(it).uri }
            } ?: listOfNotNull(data?.data)
            val uris = if (prompt.type == GeckoSession.PromptDelegate.FilePrompt.Type.MULTIPLE) selected else selected.take(1)
            if (result.resultCode != RESULT_OK || uris.isEmpty() || shuttingDown) {
                callback.complete(prompt.dismiss())
            } else {
                fileUploadInProgress = true
                Toast.makeText(this, "Preparing selected files...", Toast.LENGTH_SHORT).show()
                try {
                    executor.execute {
                        val copied = mutableListOf<Uri>()
                        val succeeded = uris.all { uri ->
                            val local = copyContentUriToCache(uri)
                            if (local != null) copied.add(local)
                            local != null
                        }
                        handler.post {
                            fileUploadInProgress = false
                            if (succeeded && !shuttingDown && !isDestroyed) {
                                callback.complete(prompt.confirm(applicationContext, copied.toTypedArray()))
                            } else {
                                copied.forEach { it.path?.let { path -> java.io.File(path).delete() } }
                                callback.complete(prompt.dismiss())
                                if (!shuttingDown && !isDestroyed) {
                                    Toast.makeText(this, "Could not read selected files. Try downloading them to this device first.", Toast.LENGTH_LONG).show()
                                }
                            }
                        }
                    }
                } catch (_: java.util.concurrent.RejectedExecutionException) {
                    fileUploadInProgress = false
                    callback.complete(prompt.dismiss())
                }
            }
        }
    }

    private fun copyContentUriToCache(uri: Uri): Uri? {
        var outputFile: java.io.File? = null
        return try {
            // A unique directory preserves the original filename without collisions.
            val uploadsDir = java.io.File(cacheDir, "fenix-picker-tmp/${java.util.UUID.randomUUID()}")
            check(uploadsDir.mkdirs()) { "Could not create upload directory" }
            var originalName = queryFileName(uri) ?: "upload"
            val mimeType = contentResolver.getType(uri)
            if (mimeType != null && !originalName.contains(".")) {
                android.webkit.MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType)?.let {
                    originalName += ".$it"
                }
            }
            originalName = originalName.replace(Regex("[^a-zA-Z0-9._-]"), "_").take(180)
            if (originalName.isBlank() || originalName == "." || originalName == "..") originalName = "upload"
            val outFile = java.io.File(uploadsDir, originalName)
            outputFile = outFile
            val input = contentResolver.openInputStream(uri) ?: error("File provider returned no stream")
            input.use { source ->
                outFile.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        if (Thread.currentThread().isInterrupted) throw java.io.InterruptedIOException()
                        val count = source.read(buffer)
                        if (count < 0) break
                        output.write(buffer, 0, count)
                    }
                }
            }
            Uri.fromFile(outFile)
        } catch (e: Exception) {
            outputFile?.delete()
            Log.e(TAG, "Failed to prepare selected upload", e)
            null
        }
    }

    private fun queryFileName(uri: Uri): String? {
        return try {
            contentResolver.query(uri, null, null, null, null)?.use { cursor ->
                val nameIndex = cursor.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
                if (cursor.moveToFirst() && nameIndex >= 0) cursor.getString(nameIndex) else null
            }
        } catch (e: Exception) {
            null
        }
    }



    private var blockedDomains = mutableListOf<String>()
    private var blockedKeywords = mutableListOf<String>()
    private var videoBlocking = true
    private var audioBlocking = true
    // School build: browser audio is always muted, including after remote policy refresh.
    private val fullMute = true
    private val soundMuted: Boolean get() = fullMute || audioBlocking

    private fun applySessionMute() {
        mediaControls.values.forEach { it.muteAudio(soundMuted) }
        tabs.forEach { it.mediaSession?.muteAudio(soundMuted) }
    }
    private var gamesBlocking = true
    private var gameDomains: List<String>? = null
    private var gameUrlPrefixes: List<String> = emptyList()
    private var dnsFilter = "family"
    private val videoExtensions = listOf(".mp4", ".webm", ".m3u8", ".ts", ".mkv", ".avi", ".mov", ".flv", ".wmv", ".3gp", ".mpd", ".m4v", ".f4v", ".m4s")
    private val audioExtensions = listOf(".mp3", ".wav", ".ogg", ".flac", ".m4a", ".aac", ".wma", ".mka", ".opus")
    private val fallbackBlockedDomains = listOf(
        "youtube.com", "youtu.be", "facebook.com", "fb.com",
        "tiktok.com", "netflix.com", "primevideo.com", "disneyplus.com",
        "hulu.com", "twitch.tv", "vimeo.com", "dailymotion.com",
        "twitter.com", "x.com", "instagram.com", "snapchat.com",
        "reddit.com", "9gag.com", "bilibili.com", "tiktokcdn.com"
    )



    private lateinit var domainTracker: DomainTracker
    private lateinit var downloadStore: DownloadStore

    private fun getErrorHtml(description: String): String {
        return """
            <!DOCTYPE html>
            <html>
            <head>
                <meta name="viewport" content="width=device-width, initial-scale=1">
                <meta name="theme-color" content="#ffffff">
                <style>
                    body { display: flex; flex-direction: column; padding: 10%; margin: 0; font-family: sans-serif; background: #fff; color: #5F6368; }
                    h2 { color: #202124; margin-top: 40px; }
                    .icon { font-size: 64px; }
                </style>
            </head>
            <body>
                <div class="icon">🦖</div>
                <h2>This site can't be reached</h2>
                <p>ERR_NAME_NOT_RESOLVED ($description)</p>
            </body>
            </html>
        """.trimIndent()
    }

    private var cachedLogoBase64: String? = null
    private fun getAppLogoBase64(): String {
        // 1. In-memory cache — free, instant
        cachedLogoBase64?.let { return it }

        // 2. Persistent prefs cache — survives cold starts, avoids re-encoding
        prefs.getString("logo_base64", null)?.let { saved ->
            cachedLogoBase64 = saved
            return saved
        }

        // 3. First-ever launch: encode once, save to prefs for all future starts
        return try {
            val drawable = packageManager.getApplicationIcon(packageName)
            val size = dp(128)
            val bmp = android.graphics.Bitmap.createBitmap(size, size, android.graphics.Bitmap.Config.ARGB_8888)
            val canvas = android.graphics.Canvas(bmp)
            drawable.setBounds(0, 0, size, size)
            drawable.draw(canvas)

            val stream = java.io.ByteArrayOutputStream()
            // WebP is ~5-10x faster to encode than PNG quality=100, and produces smaller output
            val format = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
                android.graphics.Bitmap.CompressFormat.WEBP_LOSSY
            } else {
                @Suppress("DEPRECATION")
                android.graphics.Bitmap.CompressFormat.WEBP
            }
            bmp.compress(format, 85, stream)
            bmp.recycle()

            val encoded = "data:image/webp;base64," +
                android.util.Base64.encodeToString(stream.toByteArray(), android.util.Base64.NO_WRAP)
            cachedLogoBase64 = encoded
            // Persist asynchronously — don't block the main thread for the prefs write
            executor.execute { prefs.edit().putString("logo_base64", encoded).apply() }
            encoded
        } catch (e: Exception) {
            ""
        }
    }

    private fun getNtpHtml(): String {
        var shortcutsHtml = ""
        try {
            val cachedShortcutsJson = blocklistPrefs.getString("cached_shortcuts", null)
            val shortcuts: List<Shortcut> = if (cachedShortcutsJson != null) {
                val type = object : com.google.gson.reflect.TypeToken<List<Shortcut>>() {}.type
                gson.fromJson(cachedShortcutsJson, type)
            } else {
                val jsonString = assets.open("shortcuts.json").bufferedReader().use { it.readText() }
                val type = object : com.google.gson.reflect.TypeToken<List<Shortcut>>() {}.type
                gson.fromJson(jsonString, type)
            }
            for (shortcut in shortcuts) {
                val host = try { android.net.Uri.parse(shortcut.url).host } catch (e: Exception) { "" }
                val fallbackText = if (shortcut.icon.isNotEmpty()) shortcut.icon else if (shortcut.title.isNotEmpty()) shortcut.title.substring(0, 1).uppercase() else "?"
                
                shortcutsHtml += """
                    <a href="${shortcut.url}" class="shortcut">
                        <div class="shortcut-icon">
                            <img src="https://www.google.com/s2/favicons?domain=$host&sz=64" style="width: 24px; height: 24px; border-radius: 4px;" onerror="this.outerHTML='${fallbackText}'" />
                        </div>
                        <span>${shortcut.title}</span>
                    </a>
                """.trimIndent()
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to load shortcuts.json", e)
        }

        return """
            <!DOCTYPE html>
            <html>
            <head>
                <title>New Tab</title>
                <meta name="viewport" content="width=device-width, initial-scale=1">
                <style>
                    body { 
                        display: flex; flex-direction: column; align-items: center; 
                        min-height: 100vh; overflow: hidden; margin: 0; padding-top: 48px;
                        font-family: 'Google Sans', Roboto, Arial, sans-serif; 
                        background: #F0F0F8;
                    }
                    .logo-container { margin-bottom: 24px; }
                    .search-box { 
                        display: flex; align-items: center; width: 85%; max-width: 600px; 
                        padding: 14px 24px; border-radius: 30px; 
                        background: #FFFFFF; border: none;
                        box-shadow: 0 1px 3px rgba(0,0,0,0.08), 0 1px 2px rgba(0,0,0,0.04);
                    }
                    input { 
                        flex: 1; border: none; outline: none; font-size: 16px; 
                        margin-left: 12px; color: #202124; background: transparent;
                    }
                    input::placeholder { color: #5F6368; }
                    .shortcuts-card {
                        display: flex; gap: 24px; padding: 24px 32px; margin-top: 32px;
                        background: #FFFFFF; border-radius: 24px;
                        box-shadow: 0 1px 3px rgba(0,0,0,0.04);
                        overflow-x: auto; max-width: 90%;
                    }
                    .shortcut { 
                        display: flex; flex-direction: column; align-items: center; 
                        text-decoration: none; color: #5F6368; font-size: 12px; font-weight: 500;
                        min-width: 64px;
                    }
                    .shortcut-icon { 
                        width: 48px; height: 48px; border-radius: 16px; 
                        background: #F0F0F8; display: flex; align-items: center; justify-content: center; 
                        font-size: 20px; margin-bottom: 8px; color: #202124;
                    }
                    .shortcut:hover .shortcut-icon { background: #E8E7EF; }
                </style>
            </head>
            <body>
                <div class="logo-container">
                    <img src="${getAppLogoBase64()}" style="width: 150px; height: 150px; border-radius: 24px;" alt="Chromia">
                </div>
                <div class="search-box">
                    <svg focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" fill="#5F6368"><path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"></path></svg>
                    <form action="https://www.google.com/search" method="GET" style="flex:1; display:flex;">
                        <input type="text" name="q" placeholder="Search the web" autocomplete="off" autofocus>
                    </form>
                </div>
                ${if (shortcutsHtml.isNotBlank()) "<div class=\"shortcuts-card\">\n$shortcutsHtml\n</div>" else ""}
            </body>
            </html>
        """.trimIndent()
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        window.statusBarColor = Color.parseColor("#E8E7EF")
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR

        prefs = getSharedPreferences("SafeBrowserPrefs", Context.MODE_PRIVATE)
        streamConfig = StreamConfig.fromPreferences(this)
        deviceIdentityManager = DeviceIdentityManager(this)
        blocklistPrefs = getSharedPreferences("BlocklistCache", Context.MODE_PRIVATE)
        domainTracker = DomainTracker(this)
        downloadStore = DownloadStore(this)
        lockedTabsPrefs = getSharedPreferences("LockedTabsPrefs", Context.MODE_PRIVATE)

        loadBlocklist()
        fetchBlocklist()
        setupChromeUI()
        initRemoteViewing()
        
        // Ensure window insets are applied correctly to avoid SurfaceView sizing offsets
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content)) { v, insets ->
            val systemBars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(systemBars.left, systemBars.top, systemBars.right, systemBars.bottom)
            insets
        }

        onBackPressedDispatcher.addCallback(this, object : androidx.activity.OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (shuttingDown || isDeviceLocked || isLoginOverlayVisible) return
                val tab = getActiveTab()
                if (tab?.canGoBack == true) {
                    tab.session?.goBack()
                } else if (tabs.size > 1) {
                    closeTab(activeTabId)
                } else {
                    finish()
                }
            }
        })

        if ((application as SafeBrowserApp).logoutPending) {
            performLogout()
            return
        }
        if (savedInstanceState == null) {
            // Do not clear browsing sessions on app launch/close from background;
            // sessions are cleared strictly when the student logs out.
            val restoredLocked = restoreLockedTabsState()
            if (!restoredLocked) {
                handleIntent(intent)
            }
        }
        
        startPeriodicRefresh()
        showLoginOverlay()
        handler.postDelayed({ if (!shuttingDown) checkForAppUpdate(manualCheck = false) }, 3000)

        val isLockedPersisted = prefs.getBoolean("is_device_locked", false)
        if (isLockedPersisted) {
            val lockMsg = prefs.getString("device_lock_message", "This device screen has been locked by the administrator.")
            showLockScreen(lockMsg)
        }
        
        executor.execute {
            try {
                val uploadsDir = java.io.File(cacheDir, "uploads")
                if (uploadsDir.exists()) {
                    uploadsDir.listFiles()?.forEach { it.deleteRecursively() }
                }
            } catch (e: Exception) {
                Log.e(TAG, "Failed to clean up old upload files", e)
            }
        }
    }

    override fun onResume() {
        super.onResume()
        applySessionMute()
        getActiveSession()?.setActive(true)
        val pendingUrl = pendingUpdateUrl
        val pendingVer = pendingUpdateVersion
        if (pendingUrl != null && pendingVer != null &&
            (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls())) {
            pendingUpdateUrl = null
            pendingUpdateVersion = null
            downloadAndInstallUpdate(pendingUrl, pendingVer)
        }
        if (currentPowerMode != "standby") {
            pixelCopyCapturer?.resume()
        }
    }

    override fun onPause() {
        super.onPause()
        getActiveSession()?.setActive(false)
        pixelCopyCapturer?.pause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        val tabUrls = tabs.map { it.url }
        outState.putStringArrayList("tab_urls", ArrayList(tabUrls))
        
        val activeIndex = tabs.indexOfFirst { it.id == activeTabId }
        outState.putInt("active_tab_index", activeIndex)
    }

    override fun onRestoreInstanceState(savedInstanceState: Bundle) {
        super.onRestoreInstanceState(savedInstanceState)
        if (shuttingDown) return
        val tabUrls = savedInstanceState.getStringArrayList("tab_urls")
        val savedActiveIndex = savedInstanceState.getInt("active_tab_index", -1)
        
        tabUrls?.forEach { url ->
            createNewTab(url)
        }
        
        if (savedActiveIndex != -1 && savedActiveIndex < tabs.size) {
            switchToTab(tabs[savedActiveIndex].id)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (shuttingDown) return
        setIntent(intent)
        handleIntent(intent)
    }

    private fun handleIntent(intent: Intent?) {
        val loadUrlExtra = intent?.getStringExtra("loadUrl")
        if (loadUrlExtra != null) {
            loadUrlInActiveTab(loadUrlExtra)
            return
        }
        val action = intent?.action
        if (action == Intent.ACTION_WEB_SEARCH) {
            val query = intent.getStringExtra(android.app.SearchManager.QUERY) ?: ""
            createNewTab("https://www.google.com/search?q=" + android.net.Uri.encode(query))
            return
        }

        val intentUrl = intent?.dataString
        if (intentUrl != null) {
            createNewTab(intentUrl)
        } else if (tabs.isEmpty()) {
            createNewTab(streamConfig.getNoticeBoardUrl())
        }
    }

    private fun setupChromeUI() {
        val rootLayout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#FFFFFF"))
        }

        toolbar = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#FFFFFF"))
            elevation = dp(4).toFloat()
        }

        val topRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#E8E7EF"))
            setPadding(dp(8), dp(8), dp(8), 0)
        }

        tabContainer = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            isHorizontalFadingEdgeEnabled = true
            setFadingEdgeLength(dp(32))
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        tabLayout = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
        }
        tabContainer.addView(tabLayout)
        topRow.addView(tabContainer)

        studentBadgeView = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            visibility = View.GONE
            setPadding(dp(10), dp(4), dp(10), dp(4))
            val bg = GradientDrawable().apply {
                cornerRadius = dp(16).toFloat()
                setColor(Color.parseColor("#FFFFFF"))
                setStroke(dp(1), Color.parseColor("#D1D5DB"))
            }
            background = bg
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                setMargins(dp(8), 0, dp(4), dp(4))
            }
        }
        studentNameText = TextView(this).apply {
            text = "👤 Student"
            textSize = 12f
            setTextColor(Color.parseColor("#1F2937"))
            typeface = android.graphics.Typeface.DEFAULT_BOLD
            setPadding(0, 0, dp(8), 0)
        }
        logoutBtn = TextView(this).apply {
            text = "Exit"
            textSize = 12f
            setTextColor(Color.parseColor("#DC2626"))
            typeface = android.graphics.Typeface.DEFAULT_BOLD
            isClickable = true
            setOnClickListener { confirmStudentLogout() }
        }
        studentBadgeView?.addView(studentNameText)
        studentBadgeView?.addView(logoutBtn)
        topRow.addView(studentBadgeView)

        toolbar.addView(topRow)

        addressRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(6), dp(4), dp(6), dp(6))
            layoutTransition = android.animation.LayoutTransition()
        }

        backBtn = createIconButton(R.drawable.ic_back) {
            getActiveSession()?.goBack()
        }

        forwardBtn = createIconButton(R.drawable.ic_forward) {
            getActiveSession()?.goForward()
        }

        refreshBtn = createIconButton(R.drawable.ic_refresh) {
            if (isLoading) {
                getActiveSession()?.stop()
                setLoadingState(false)
            } else {
                val session = getActiveSession()
                val tab = getActiveTab()
                if (session != null) {
                    if (tab?.url?.startsWith("data:") == true && !tab.intendedUrl.isNullOrBlank()) {
                        loadUrlInSession(session, tab.intendedUrl!!)
                    } else if (tab?.url.isNullOrBlank() || tab?.url == "about:blank") {
                        tab?.url?.takeIf { it.isNotBlank() }?.let { loadUrlInSession(session, it) } ?: session.reload()
                    } else {
                        session.reload()
                    }
                }
            }
        }

        val homeBtn = createIconButton(R.drawable.ic_home) {
            getActiveSession()?.let { loadUrlInSession(it, streamConfig.getNoticeBoardUrl()) }
        }

        val addressBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(2), dp(12), dp(2))
            val shape = GradientDrawable().apply {
                cornerRadius = dp(24).toFloat()
                setColor(Color.parseColor("#F0F0F8"))
            }
            background = shape
            layoutParams = LinearLayout.LayoutParams(0, dp(48), 1f).apply {
                setMargins(dp(8), 0, dp(8), 0)
            }
        }

        val lockIcon = ImageView(this).apply {
            setImageResource(R.drawable.ic_lock)
            setColorFilter(Color.parseColor("#5F6368"))
            layoutParams = LinearLayout.LayoutParams(dp(20), dp(20)).apply { setMargins(0, 0, dp(8), 0) }
        }
        addressBar.addView(lockIcon)

        val menuBtn = createIconButton(R.drawable.ic_menu) { }
        menuBtn.setOnClickListener { showMenu(menuBtn) }

        urlInput = EditText(this).apply {
            hint = "Search or type URL"
            setBackgroundColor(Color.TRANSPARENT)
            setTextColor(Color.parseColor("#202124"))
            setHintTextColor(Color.parseColor("#5F6368"))
            textSize = 16f
            maxLines = 1
            isSingleLine = true
            setPadding(dp(4), 0, dp(4), 0)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            imeOptions = EditorInfo.IME_ACTION_GO
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1f)
            setOnEditorActionListener { _, actionId, event ->
                val isGoPress = actionId == EditorInfo.IME_ACTION_GO ||
                    actionId == EditorInfo.IME_ACTION_SEARCH ||
                    actionId == EditorInfo.IME_ACTION_DONE ||
                    (event != null && event.keyCode == android.view.KeyEvent.KEYCODE_ENTER && event.action == android.view.KeyEvent.ACTION_DOWN)
                if (isGoPress) {
                    loadUrlInActiveTab(text.toString())
                    urlInput.clearFocus()
                    hideKeyboard()
                    true
                } else false
            }
            setOnFocusChangeListener { _, hasFocus ->
                updateAddressBarDisplay()
                val visibility = if (hasFocus) View.GONE else View.VISIBLE
                backBtn.visibility = visibility
                forwardBtn.visibility = visibility
                refreshBtn.visibility = visibility
                homeBtn.visibility = visibility
                menuBtn.visibility = visibility

                if (hasFocus) {
                    post { selectAll() }
                } else {
                    hideKeyboard()
                }
            }
            setOnClickListener {
                if (!hasFocus()) requestFocus()
            }
        }
        addressBar.addView(urlInput)

        addressRow.addView(backBtn)
        addressRow.addView(forwardBtn)
        addressRow.addView(refreshBtn)
        addressRow.addView(homeBtn)
        addressRow.addView(addressBar)
        addressRow.addView(menuBtn)

        toolbar.addView(addressRow)

        progressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(3))
            visibility = View.GONE
            isIndeterminate = false
        }
        toolbar.addView(progressBar)

        rootLayout.addView(toolbar)

        webViewContainer = FrameLayout(this).apply {
            layoutParams = android.view.ViewGroup.LayoutParams(
                android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                android.view.ViewGroup.LayoutParams.MATCH_PARENT
            )
        }
        mainGeckoView = GeckoView(this).apply {
            // Always use BACKEND_TEXTURE_VIEW so that Android Window-level PixelCopy captures
            // the full web browsing content into remote view frames and audit snapshots.
            // (Standard SurfaceView punches a hole in the window buffer, appearing as solid black in captures).
            setViewBackend(GeckoView.BACKEND_TEXTURE_VIEW)
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }
        webViewContainer.addView(mainGeckoView)

        val contentFrame = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.MATCH_PARENT,
                1f
            )
        }
        contentFrame.addView(webViewContainer)

        downloadPopupBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            visibility = View.GONE
            setPadding(dp(16), dp(12), dp(12), dp(12))
            val shape = GradientDrawable().apply {
                cornerRadius = dp(8).toFloat()
                setColor(Color.parseColor("#323232"))
            }
            background = shape
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM
            ).apply { setMargins(dp(12), dp(12), dp(12), dp(12)) }
            elevation = dp(6).toFloat()
        }
        downloadPopupText = TextView(this).apply {
            setTextColor(Color.WHITE)
            textSize = 14f
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        downloadPopupBar.addView(downloadPopupText)
        contentFrame.addView(downloadPopupBar)

        rootLayout.addView(contentFrame)

        setContentView(rootLayout)
        geckoRuntime = (application as SafeBrowserApp).geckoRuntime
        preWarmSession()

        // Preserve HTTP/image caches: clearing them made every restart a cold load.

        // Install WebExtension for network-level media/subresource blocking
        geckoRuntime.webExtensionController
            .ensureBuiltIn("resource://android/assets/extension/", "enforcer@safebrowser.yourcompany.com")
            .accept(
                { extension ->
                    if (shuttingDown) return@accept
                    Log.i(TAG, "SafeBrowser Enforcer extension installed")
                    enforcerExtension = extension
                    extension?.setMessageDelegate(object : WebExtension.MessageDelegate {
                        override fun onConnect(port: WebExtension.Port) {
                            if (shuttingDown) { port.disconnect(); return }
                            Log.i(TAG, "Extension port connected: ${port.name}")
                            enforcerPort = port
                            port.setDelegate(object : WebExtension.PortDelegate {
                                override fun onPortMessage(message: Any, port: WebExtension.Port) {
                                    if (message is org.json.JSONObject) {
                                        val type = message.optString("type")
                                        if (type == "MEDIA_BLOCKED") {
                                            val mediaType = message.optString("mediaType")
                                            runOnUiThread {
                                                Toast.makeText(this@MainActivity, "$mediaType blocked", Toast.LENGTH_SHORT).show()
                                            }
                                        }
                                    }
                                }
                                override fun onDisconnect(port: WebExtension.Port) {
                                    Log.w(TAG, "Extension port disconnected")
                                    if (enforcerPort == port) {
                                        enforcerPort = null
                                    }
                                }
                            })
                            runOnUiThread { updateExtensionPolicy() }
                        }
                    }, "safebrowser")
                },
                { e ->
                    Log.e(TAG, "Failed to install SafeBrowser Enforcer", e)
                    runOnUiThread {
                        if (!shuttingDown) Toast.makeText(this, "Some content filters could not start.", Toast.LENGTH_LONG).show()
                    }
                }
            )
    }

    private fun showDownloadStartedPopup(record: DownloadRecord) {
        downloadPopupDismissRunnable?.let { handler.removeCallbacks(it) }
        downloadPopupText.text = "Downloading ${record.fileName}"
        downloadPopupBar.removeAllViews()
        downloadPopupBar.addView(downloadPopupText)
        downloadPopupBar.addView(TextView(this).apply {
            text = "VIEW"
            setTextColor(Color.parseColor("#8AB4F8"))
            textSize = 14f
            setPadding(dp(12), 0, dp(12), 0)
            isClickable = true
            setOnClickListener {
                startActivity(Intent(this@MainActivity, DownloadsActivity::class.java))
                downloadPopupBar.visibility = View.GONE
            }
        })
        downloadPopupBar.addView(TextView(this).apply {
            text = "\u2715"
            setTextColor(Color.parseColor("#9AA0A6"))
            textSize = 14f
            setPadding(dp(8), 0, 0, 0)
            isClickable = true
            setOnClickListener { downloadPopupBar.visibility = View.GONE }
        })
        downloadPopupBar.visibility = View.VISIBLE
        downloadPopupBar.bringToFront()
        val dismiss = Runnable { downloadPopupBar.visibility = View.GONE }
        downloadPopupDismissRunnable = dismiss
        handler.postDelayed(dismiss, 6000L)
    }

    private fun hideKeyboard() {
        val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        imm.hideSoftInputFromWindow(urlInput.windowToken, 0)
    }

    private fun createIconButton(iconRes: Int, sizeDp: Int = 48, onClick: () -> Unit): ImageView {
        val touchSize = dp(maxOf(sizeDp, 48))
        val iconInset = dp((maxOf(sizeDp, 48) - 24) / 2)
        val outValue = TypedValue()
        theme.resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, outValue, true)
        return ImageView(this).apply {
            setImageResource(iconRes)
            setColorFilter(Color.parseColor("#5F6368"))
            layoutParams = LinearLayout.LayoutParams(touchSize, touchSize).apply { setMargins(dp(2), 0, dp(2), 0) }
            setPadding(iconInset, iconInset, iconInset, iconInset)
            isClickable = true
            isFocusable = true
            if (outValue.resourceId != 0) setBackgroundResource(outValue.resourceId)
            setOnClickListener { onClick() }
        }
    }

    private fun createNewTab(url: String, force: Boolean = false, markLocked: Boolean = false, initialTitle: String? = null) {
        if (isAllTabsLocked && !force && !markLocked) {
            Toast.makeText(this, "Opening new tabs is disabled while tabs are locked", Toast.LENGTH_SHORT).show()
            return
        }
        val targetUrl = if (url == "safebrowser://ntp" || url.isBlank()) streamConfig.getNoticeBoardUrl() else url
        val tabId = tabCounter.incrementAndGet()
        val session = getOrCreateSession()
        val tabData = TabData(
            id = tabId,
            url = targetUrl,
            title = initialTitle ?: "New Tab",
            session = session,
            isLocked = markLocked || isAllTabsLocked
        )
        tabs.add(tabData)
        switchToTab(tabId)
        loadUrlInSession(session, targetUrl)
        syncTabLockStateToRemote()
        
        tabLayout.post {
            val newTabView = tabLayout.getChildAt(tabLayout.childCount - 1)
            if (newTabView != null) {
                newTabView.scaleX = 0.8f
                newTabView.scaleY = 0.8f
                newTabView.alpha = 0f
                newTabView.animate().scaleX(1f).scaleY(1f).alpha(1f).setDuration(250)
                    .setInterpolator(android.view.animation.OvershootInterpolator())
                    .start()
            }
        }
    }

    private fun getOrCreateSession(openNow: Boolean = true): GeckoSession {
        if (!openNow) return createSession(false)
        val session = preWarmedSession ?: createSession(true)
        preWarmedSession = null
        preWarmSession()
        return session
    }

    private fun preWarmSession() {
        if (shuttingDown || preWarmRunnable != null || preWarmedSession != null) return
        preWarmRunnable = Runnable {
            preWarmRunnable = null
            if (!shuttingDown && preWarmedSession == null) {
                val session = createSession(true)
                session.setActive(false)
                // Pre-load the NTP into the background session so it renders instantly when consumed
                session.load(GeckoSession.Loader().data(getNtpHtml().toByteArray(), "text/html"))
                preWarmedSession = session
            }
        }
        handler.postDelayed(preWarmRunnable!!, 500)
    }

    private fun createSession(openNow: Boolean = true): GeckoSession {
        val settings = GeckoSessionSettings.Builder()
            .usePrivateMode(false)
            .build()
        val session = GeckoSession(settings)
        mediaControls[session] = SessionMediaControl(session).also { it.muteAudio(soundMuted) }
        session.navigationDelegate = SafeNavigationDelegate()
        session.progressDelegate = SafeProgressDelegate()
        session.contentDelegate = SafeContentDelegate()
        session.permissionDelegate = SafePermissionDelegate()
        session.promptDelegate = SafePromptDelegate()
        session.historyDelegate = SafeHistoryDelegate()
        session.scrollDelegate = SafeScrollDelegate()
        session.mediaSessionDelegate = SafeMediaSessionDelegate()
        if (openNow) session.open(geckoRuntime)
        return session
    }
    


    private fun startDownload(
        url: String,
        contentDisposition: String?,
        mimeType: String?,
        bodyStream: java.io.InputStream? = null
    ) {
        if (shuttingDown) {
            try { bodyStream?.close() } catch (_: Exception) {}
            return
        }
        val cleanMime = mimeType?.substringBefore(';')?.trim()?.takeIf { it.isNotBlank() }
        val downloadName = android.webkit.URLUtil.guessFileName(url, contentDisposition, cleanMime)
        if (isBlocked(url) || isBlockedMedia(url, cleanMime, downloadName)) {
            try { bodyStream?.close() } catch (_: Exception) {}
            Toast.makeText(this, "Download blocked by browser policy", Toast.LENGTH_SHORT).show()
            return
        }

        val isDataUrl = url.startsWith("data:", ignoreCase = true)
        val isBlobUrl = url.startsWith("blob:", ignoreCase = true)

        // Use direct stream saving whenever GeckoView gave us response.body (works for blob:, data:,
        // and cookie/auth-protected downloads like Claude AI / ChatGPT PDFs), or for data: URLs.
        if (bodyStream != null || isDataUrl || isBlobUrl) {
            val folder = Environment.DIRECTORY_DOWNLOADS
            val safeName = ensureUniqueDownloadName(folder, downloadName)
            Toast.makeText(this, "Downloading $safeName...", Toast.LENGTH_SHORT).show()
            executor.execute {
                try {
                    val inputBytes: ByteArray? = if (bodyStream == null && isDataUrl) {
                        decodeDataUrlBytes(url)
                    } else null

                    val savedUri: Uri? = saveStreamToDownloads(
                        fileName = safeName,
                        mimeType = cleanMime ?: "application/octet-stream",
                        stream = bodyStream ?: inputBytes?.inputStream()
                    )
                    val record = DownloadRecord(
                        downloadId = -System.currentTimeMillis(),
                        fileName = safeName,
                        mimeType = cleanMime ?: "application/octet-stream",
                        folder = folder,
                        timestamp = System.currentTimeMillis(),
                        sourceUrl = url,
                        contentUri = savedUri?.toString()
                    )
                    downloadStore.add(record)
                    runOnUiThread {
                        if (!isFinishing && !isDestroyed) {
                            Toast.makeText(this, "Downloaded $safeName", Toast.LENGTH_SHORT).show()
                            showDownloadStartedPopup(record)
                        }
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "Stream download failed for $url", e)
                    runOnUiThread {
                        if (!isFinishing && !isDestroyed) {
                            Toast.makeText(this, "Couldn't download $safeName", Toast.LENGTH_SHORT).show()
                        }
                    }
                } finally {
                    try { bodyStream?.close() } catch (_: Exception) {}
                }
            }
            return
        }

        try {
            val fileName = URLUtil.guessFileName(url, contentDisposition, cleanMime)
            val folder = Environment.DIRECTORY_DOWNLOADS
            val downloadsDir = Environment.getExternalStoragePublicDirectory(folder)
            val originalFile = java.io.File(downloadsDir, fileName)

            val doDownload = { finalName: String ->
                val request = DownloadManager.Request(Uri.parse(url)).apply {
                    if (cleanMime != null) setMimeType(cleanMime)
                    addRequestHeader("User-Agent", "Mozilla/5.0 (Android 14; Mobile; rv:128.0) Gecko/128.0 Firefox/128.0")
                    setDescription("Downloading file...")
                    setTitle(finalName)
                    setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    setDestinationInExternalPublicDir(folder, finalName)
                }
                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                val downloadId = dm.enqueue(request)
                val record = DownloadRecord(downloadId, finalName, cleanMime ?: "*/*", folder, System.currentTimeMillis(), url)
                downloadStore.add(record)
                Toast.makeText(this, "Downloading $finalName", Toast.LENGTH_SHORT).show()
                showDownloadStartedPopup(record)
            }

            if (originalFile.exists()) {
                android.app.AlertDialog.Builder(this)
                    .setTitle("File already exists")
                    .setMessage("You have already downloaded '$fileName'. Do you want to download it again?")
                    .setPositiveButton("Download Again") { _, _ ->
                        doDownload(ensureUniqueDownloadName(folder, fileName))
                    }
                    .setNegativeButton("Cancel", null)
                    .show()
            } else {
                doDownload(fileName)
            }
        } catch (e: Exception) {
            Log.e(TAG, "Download failed", e)
            Toast.makeText(this, "Couldn't start download", Toast.LENGTH_SHORT).show()
        }
    }

    private fun ensureUniqueDownloadName(folder: String, fileName: String): String {
        val dir = Environment.getExternalStoragePublicDirectory(folder)
        var candidate = fileName
        var counter = 1
        while (java.io.File(dir, candidate).exists()) {
            val dotIndex = fileName.lastIndexOf(".")
            val name = if (dotIndex > 0) fileName.substring(0, dotIndex) else fileName
            val ext = if (dotIndex > 0) fileName.substring(dotIndex) else ""
            candidate = "$name ($counter)$ext"
            counter++
        }
        return candidate
    }

    private fun decodeDataUrlBytes(dataUrl: String): ByteArray {
        val commaIdx = dataUrl.indexOf(',')
        if (commaIdx < 0) return ByteArray(0)
        val meta = dataUrl.substring(5, commaIdx)
        val payload = dataUrl.substring(commaIdx + 1)
        return if (meta.contains(";base64", ignoreCase = true)) {
            android.util.Base64.decode(payload, android.util.Base64.DEFAULT)
        } else {
            Uri.decode(payload).toByteArray(Charsets.UTF_8)
        }
    }

    private var pendingUpdateUrl: String? = null
    private var pendingUpdateVersion: String? = null
    private var updatePromptShown = false

    private fun checkForAppUpdate(manualCheck: Boolean = false) {
        if (shuttingDown) return
        val baseUrl = streamConfig.getHttpBaseUrl()
        if (baseUrl.isBlank()) return
        executor.execute {
            try {
                val url = URL("$baseUrl/api/app/version")
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 5000
                    readTimeout = 5000
                }
                if (conn.responseCode == 200) {
                    val body = conn.inputStream.bufferedReader().use { it.readText() }
                    val json = org.json.JSONObject(body)
                    val serverCode = json.optLong("versionCode", 0L)
                    val serverName = json.optString("versionName", serverCode.toString())
                    val downloadPath = json.optString("downloadPath", "/download/SafeBrowser.apk")
                    val pkgInfo = packageManager.getPackageInfo(packageName, 0)
                    val currentCode = androidx.core.content.pm.PackageInfoCompat.getLongVersionCode(pkgInfo)

                    if (serverCode > currentCode) {
                        val fullUrl = if (downloadPath.startsWith("http")) downloadPath else "$baseUrl$downloadPath"
                        runOnUiThread {
                            if (isFinishing || isDestroyed) return@runOnUiThread
                            if (!manualCheck && updatePromptShown) return@runOnUiThread
                            updatePromptShown = true
                            android.app.AlertDialog.Builder(this)
                                .setTitle("App Update Available (v$serverName)")
                                .setMessage("A newer version of SafeBrowser is ready on the server. Update in place without losing settings?")
                                .setPositiveButton("Update Now") { _, _ ->
                                    downloadAndInstallUpdate(fullUrl, serverName)
                                }
                                .setNegativeButton("Later", null)
                                .show()
                        }
                    } else if (manualCheck) {
                        runOnUiThread {
                            if (!isFinishing && !isDestroyed) {
                                Toast.makeText(this, "App is up to date (v${pkgInfo.versionName})", Toast.LENGTH_SHORT).show()
                            }
                        }
                    }
                }
            } catch (e: Exception) {
                Log.d(TAG, "Update check skipped: ${e.message}")
                if (manualCheck) {
                    runOnUiThread {
                        if (!isFinishing && !isDestroyed) {
                            Toast.makeText(this, "Could not reach update server", Toast.LENGTH_SHORT).show()
                        }
                    }
                }
            }
        }
    }

    private fun downloadAndInstallUpdate(apkUrl: String, versionName: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            pendingUpdateUrl = apkUrl
            pendingUpdateVersion = versionName
            android.app.AlertDialog.Builder(this)
                .setTitle("Allow App Updates")
                .setMessage("Please enable 'Allow from this source' once so SafeBrowser can install updates directly.")
                .setPositiveButton("Open Settings") { _, _ ->
                    val intent = Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
                        data = Uri.parse("package:$packageName")
                    }
                    startActivity(intent)
                }
                .setNegativeButton("Cancel", null)
                .show()
            return
        }

        val progress = android.app.AlertDialog.Builder(this)
            .setTitle("Downloading Update (v$versionName)")
            .setMessage("Downloading APK from server…")
            .setCancelable(false)
            .create()
        progress.show()

        executor.execute {
            try {
                val updatesDir = java.io.File(cacheDir, "updates").apply { if (!exists()) mkdirs() }
                val apkFile = java.io.File(updatesDir, "SafeBrowser-update.apk")
                val conn = (URL(apkUrl).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 15000
                    readTimeout = 60000
                }
                conn.inputStream.use { input ->
                    java.io.FileOutputStream(apkFile).use { output ->
                        input.copyTo(output)
                    }
                }
                val contentUri = androidx.core.content.FileProvider.getUriForFile(
                    this,
                    "$packageName.fileprovider",
                    apkFile
                )
                runOnUiThread {
                    try { progress.dismiss() } catch (_: Exception) {}
                    if (isFinishing || isDestroyed) return@runOnUiThread
                    val installIntent = Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(contentUri, "application/vnd.android.package-archive")
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    startActivity(installIntent)
                }
            } catch (e: Exception) {
                Log.e(TAG, "Self-update download failed", e)
                runOnUiThread {
                    try { progress.dismiss() } catch (_: Exception) {}
                    if (!isFinishing && !isDestroyed) {
                        Toast.makeText(this, "Update download failed: ${e.message}", Toast.LENGTH_LONG).show()
                    }
                }
            }
        }
    }

    private fun saveStreamToDownloads(
        fileName: String,
        mimeType: String,
        stream: java.io.InputStream?
    ): Uri? {
        requireNotNull(stream) { "Empty download stream" }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = android.content.ContentValues().apply {
                put(android.provider.MediaStore.Downloads.DISPLAY_NAME, fileName)
                put(android.provider.MediaStore.Downloads.MIME_TYPE, mimeType)
                put(android.provider.MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                put(android.provider.MediaStore.Downloads.IS_PENDING, 1)
            }
            val resolver = contentResolver
            val uri = resolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: throw IllegalStateException("MediaStore insert returned null")
            try {
                resolver.openOutputStream(uri)?.use { out ->
                    stream.use { input -> input.copyTo(out) }
                } ?: throw IllegalStateException("Failed opening MediaStore output stream")
                val doneValues = android.content.ContentValues().apply {
                    put(android.provider.MediaStore.Downloads.IS_PENDING, 0)
                }
                resolver.update(uri, doneValues, null, null)
                return uri
            } catch (e: Exception) {
                try { resolver.delete(uri, null, null) } catch (_: Exception) {}
                throw e
            }
        } else {
            val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            if (!dir.exists()) dir.mkdirs()
            val dest = java.io.File(dir, fileName)
            java.io.FileOutputStream(dest).use { out ->
                stream.use { input -> input.copyTo(out) }
            }
            return Uri.fromFile(dest)
        }
    }

    private fun publicFolderFor(mimeType: String?, fileName: String): String {
        val mime = (mimeType ?: "").lowercase()
        val ext = fileName.substringAfterLast('.', "").lowercase()
        return when {
            mime.startsWith("image/") || ext in setOf("jpg", "jpeg", "png", "gif", "webp", "bmp", "heic") ->
                Environment.DIRECTORY_PICTURES
            mime.startsWith("video/") || ext in setOf("mp4", "mkv", "webm", "avi", "mov", "3gp") ->
                Environment.DIRECTORY_MOVIES
            mime.startsWith("audio/") || ext in setOf("mp3", "wav", "ogg", "m4a", "flac") ->
                Environment.DIRECTORY_MUSIC
            mime == "application/pdf" || mime.startsWith("application/msword") ||
                mime.startsWith("application/vnd") || ext in setOf("pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv") ->
                Environment.DIRECTORY_DOCUMENTS
            else -> Environment.DIRECTORY_DOWNLOADS
        }
    }

    private fun updateNavButtons() {
        val tab = getActiveTab() ?: return
        backBtn.isEnabled = tab.canGoBack
        backBtn.alpha = if (tab.canGoBack) 1.0f else 0.3f
        forwardBtn.isEnabled = tab.canGoForward
        forwardBtn.alpha = if (tab.canGoForward) 1.0f else 0.3f
    }

    private fun switchToTab(tabId: Int) {
        activeTabId = tabId
        tabs.forEach { tab ->
            val isActive = tab.id == tabId
            tab.session?.setActive(isActive)
        }
        
        val activeTab = tabs.find { it.id == tabId }
        activeTab?.let {
            if (it.needsReload) {
                it.needsReload = false
                recreateTabSession(it)
            } else it.session?.let { session -> mainGeckoView.setSession(session) }
        }
        applySessionMute()
        activeTab?.let {
            remoteViewingClient?.updateActiveTab(it.url, it.title)
            updateAddressBarDisplay()
            setLoadingState(it.isLoading)
            updateNavButtons()
            auditSnapshotRunnable?.let { r -> handler.removeCallbacks(r) }
            auditSnapshotRunnable = null
            if (!it.isLoading && it.url.isNotBlank() && it.lastAuditedUrl != it.url) {
                scheduleAuditSnapshot(it)
            }
        }
        updateTabUI()
        syncTabLockStateToRemote()
    }

    private fun closeTab(tabId: Int) {
        val tabIndex = tabs.indexOfFirst { it.id == tabId }
        if (tabIndex == -1) return
        val tab = tabs[tabIndex]
        if (tab.isLocked || isAllTabsLocked) {
            Toast.makeText(this, "This tab is locked by administrator", Toast.LENGTH_SHORT).show()
            return
        }
        val wasActive = tab.id == activeTabId
        tab.session?.let { mediaControls.remove(it) }
        
        tab.session?.close()
        tabs.removeAt(tabIndex)

        if (wasActive) {
            if (tabs.isNotEmpty()) {
                switchToTab(tabs.last().id)
            } else {
                mainGeckoView.releaseSession()
                activeTabId = -1
                finish()
            }
        } else {
            updateTabUI()
        }
        syncTabLockStateToRemote()
    }

    private fun updateTabUI() {
        tabLayout.removeAllViews()
        tabs.forEach { tab ->
            val isActive = tab.id == activeTabId
            val tabView = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(16), dp(8), dp(16), dp(8))
                val shape = GradientDrawable().apply {
                    val radius = dp(12).toFloat()
                    cornerRadii = floatArrayOf(radius, radius, radius, radius, 0f, 0f, 0f, 0f)
                    setColor(if (isActive) Color.parseColor("#FFFFFF") else Color.TRANSPARENT)
                }
                background = shape
                layoutParams = LinearLayout.LayoutParams(
                    dp(220),
                    dp(44)
                ).apply { setMargins(0, 0, dp(4), 0) }
                
                if (isActive) {
                    elevation = dp(3).toFloat()
                }

                isClickable = true
                setOnClickListener { switchToTab(tab.id) }
            }

            val faviconView = ImageView(this).apply {
                val size = dp(16)
                layoutParams = LinearLayout.LayoutParams(size, size).apply {
                    setMargins(0, 0, dp(6), 0)
                }
                if (tab.favicon != null) {
                    setImageBitmap(tab.favicon)
                    visibility = View.VISIBLE
                } else if (tab.title == "New Tab") {
                    visibility = View.GONE
                } else {
                    setImageResource(android.R.drawable.ic_menu_search)
                    setColorFilter(Color.parseColor("#9AA0A6"))
                    visibility = View.VISIBLE
                }
            }
            tabView.addView(faviconView)

            val titleView = TextView(this).apply {
                text = tab.title
                setSingleLine(true)
                ellipsize = android.text.TextUtils.TruncateAt.END
                textSize = 13f
                includeFontPadding = false
                setTextColor(Color.parseColor(if (isActive) "#202124" else "#5F6368"))
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                    setMargins(0, 0, dp(8), 0)
                }
            }
            tabView.addView(titleView)

            val isTabLocked = tab.isLocked || isAllTabsLocked
            val closeBtn = TextView(this).apply {
                text = if (isTabLocked) "\uD83D\uDD12" else "\u2715"
                textSize = if (isTabLocked) 12f else 14f
                setTextColor(Color.parseColor(if (isTabLocked) "#10B981" else if (isActive) "#5F6368" else "#9AA0A6"))
                minWidth = dp(32)
                minHeight = dp(32)
                gravity = Gravity.CENTER
                isClickable = true
                setOnClickListener {
                    if (isTabLocked) {
                        Toast.makeText(this@MainActivity, "This tab is locked by administrator", Toast.LENGTH_SHORT).show()
                    } else {
                        closeTab(tab.id)
                    }
                }
            }
            tabView.addView(closeBtn)

            tabLayout.addView(tabView)
        }

        if (!isAllTabsLocked) {
            val newTabBtn = createIconButton(R.drawable.ic_add, sizeDp = 36) { createNewTab(streamConfig.getNoticeBoardUrl()) }
            tabLayout.addView(newTabBtn)
        }

        tabLayout.post {
            val activeIndex = tabs.indexOfFirst { it.id == activeTabId }
            if (activeIndex != -1 && activeIndex < tabLayout.childCount) {
                val child = tabLayout.getChildAt(activeIndex)
                val scrollX = child.left - (tabContainer.width - child.width) / 2
                tabContainer.smoothScrollTo(scrollX.coerceAtLeast(0), 0)
            }
        }
    }

    
    private fun recreateTabSession(tab: TabData) {
        if (shuttingDown || tabs.none { it === tab }) return
        val recoveryUrl = tab.intendedUrl?.takeUnless { it.startsWith("data:") } ?: tab.url
        if (tab.id == activeTabId) mainGeckoView.releaseSession()
        tab.session?.let { mediaControls.remove(it) }
        tab.session?.close()
        
        val newSession = getOrCreateSession()
        tab.session = newSession
        tab.mediaSession = null
        tab.progress = 0
        if (tab.id == activeTabId) {
            mainGeckoView.setSession(newSession)
        }
        
        tab.needsReload = false
        loadUrlInSession(newSession, recoveryUrl)
    }

    private fun getActiveSession(): GeckoSession? {
        val tab = getActiveTab() ?: return null
        return tab.session
    }

    private fun getActiveTab(): TabData? {
        return tabs.find { it.id == activeTabId }
    }

    private fun loadUrlInActiveTab(input: String, force: Boolean = false) {
        if (input.isBlank()) return
        val currentTab = getActiveTab()
        if ((currentTab?.isLocked == true || isAllTabsLocked) && !force) {
            Toast.makeText(this, "🔒 Navigation is locked on this tab", Toast.LENGTH_SHORT).show()
            updateAddressBarDisplay()
            return
        }
        val url = when {
            input.startsWith("safebrowser://") -> input
            input.startsWith("http://") || input.startsWith("https://") -> input
            input.contains(".") && !input.contains(" ") -> "https://$input"
            else -> "https://www.google.com/search?q=" + android.net.Uri.encode(input)
        }
        val session = getActiveSession() ?: return
        loadUrlInSession(session, url)
    }

    private fun loadUrlInSession(session: GeckoSession, url: String) {
        if (shuttingDown) return
        Log.d(TAG, "loadUrlInSession: $url")
        val tab = findTabFor(session)
        tab?.intendedUrl = url
        
        if (url == "safebrowser://ntp") {
            session.load(GeckoSession.Loader()
                .data(getNtpHtml().toByteArray(), "text/html"))
            urlInput.setText("")
            return
        }
        if (isBlocked(url)) {
            session.load(GeckoSession.Loader()
                .data(getBlockedHtml(url).toByteArray(), "text/html"))
            urlInput.setText(url)
            return
        }
        setLoadingState(true)
        tab?.url = url
        session.load(GeckoSession.Loader().uri(url))
    }

    private fun setLoadingState(loading: Boolean) {
        progressBar.animate().cancel()
        isLoading = loading
        val tab = getActiveTab()
        tab?.isLoading = loading
        
        loadWatchdogRunnable?.let { handler.removeCallbacks(it) }
        progressShowRunnable?.let { handler.removeCallbacks(it) }

        if (loading) {
            refreshBtn.setImageResource(R.drawable.ic_close)
            
            // Sync progress bar for active tab
            progressBar.visibility = View.VISIBLE
            progressBar.alpha = 1f
            progressBar.progress = tab?.progress?.coerceAtLeast(5) ?: 5
            
            loadWatchdogRunnable = Runnable {
                if (isLoading) {
                    setLoadingState(false)
                    Toast.makeText(this, "Page is taking too long. Use Restart current tab in the menu if it is stuck.", Toast.LENGTH_LONG).show()
                }
            }
            handler.postDelayed(loadWatchdogRunnable!!, LOAD_WATCHDOG_MS)
        } else {

            
            refreshBtn.setImageResource(R.drawable.ic_refresh)
            
            // If switching to a tab that isn't loading, hide the bar immediately.
            // (If a load just finished on the active tab, onPageStop handles the smooth finish).
            if (progressBar.progress >= 100 || progressBar.alpha < 1f) {
                progressBar.visibility = View.GONE
            } else {
                // If it's just a switch to a loaded tab, hide it.
                progressBar.visibility = View.GONE
            }
        }
    }

    private fun updateAddressBarDisplay() {
        val tab = getActiveTab() ?: return
        val url = tab.url
        
        if (urlInput.hasFocus()) return

        if (url.startsWith("http")) {
            try {
                if (urlInput.text.toString() != url) {
                    urlInput.setText(url)
                    urlInput.setSelection(0)
                    urlInput.ellipsize = android.text.TextUtils.TruncateAt.END
                }
            } catch (e: Exception) {
                if (urlInput.text.toString() != url) {
                    urlInput.setText(url)
                    urlInput.setSelection(0)
                }
            }
        } else {
            val intended = tab.intendedUrl
            val displayStr = if (url == "safebrowser://ntp" || url == "about:blank") "" 
                             else if (url.startsWith("data:") && intended != null && intended != "safebrowser://ntp") intended
                             else if (url.startsWith("data:")) ""
                             else url
            
            if (urlInput.text.toString() != displayStr) {
                urlInput.setText(displayStr)
            }
        }
    }

    private fun showMenu(anchor: View) {
        val popupView = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val shape = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(Color.parseColor("#FFFFFF"))
            }
            background = shape
            setPadding(0, dp(8), 0, dp(8))
        }

        val popupWindow = android.widget.PopupWindow(popupView, dp(240), LinearLayout.LayoutParams.WRAP_CONTENT, true).apply {
            elevation = dp(8).toFloat()
            setBackgroundDrawable(android.graphics.drawable.ColorDrawable(Color.TRANSPARENT))
        }

        val addMenuItem = { text: String, onClick: () -> Unit ->
            val itemView = TextView(this).apply {
                this.text = text
                setTextColor(Color.parseColor("#202124"))
                textSize = 16f
                setPadding(dp(20), dp(14), dp(20), dp(14))
                isClickable = true
                
                val outValue = TypedValue()
                theme.resolveAttribute(android.R.attr.selectableItemBackground, outValue, true)
                setBackgroundResource(outValue.resourceId)
                
                setOnClickListener {
                    onClick()
                    popupWindow.dismiss()
                }
            }
            popupView.addView(itemView)
        }

        addMenuItem("New Tab") { createNewTab(streamConfig.getNoticeBoardUrl()) }
        addMenuItem("Public Notice Board") { createNewTab(streamConfig.getNoticeBoardUrl()) }
        addMenuItem("Reload") { getActiveSession()?.reload() }
        addMenuItem("Restart current tab") {
            getActiveTab()?.let { tab ->
                android.app.AlertDialog.Builder(this)
                    .setTitle("Restart this tab?")
                    .setMessage("This can recover a stuck page. Unsaved text on this tab will be lost; other tabs stay open.")
                    .setPositiveButton("Restart") { _, _ -> recreateTabSession(tab) }
                    .setNegativeButton("Cancel", null).show()
            }
        }
        addMenuItem(if (soundMuted) "Sound: Muted by policy" else "Sound: Allowed by policy") {}
        addMenuItem("Downloads") { startActivity(Intent(this, DownloadsActivity::class.java)) }
        addMenuItem("History") { startActivity(Intent(this, HistoryActivity::class.java)) }
        addMenuItem("Tracked Domains: " + domainTracker.getTrackedCount()) {}
        addMenuItem("Upload Domains Now") {
            domainTracker.uploadDomains()
            Toast.makeText(this, "Uploading domains...", Toast.LENGTH_SHORT).show()
        }
        addMenuItem("Refresh Blocklist") {
            fetchBlocklist()
            Toast.makeText(this, "Refreshing blocklist...", Toast.LENGTH_SHORT).show()
        }
        addMenuItem("Check for App Update") {
            checkForAppUpdate(manualCheck = true)
        }

        addMenuItem("Logout Student") {
            confirmStudentLogout()
        }

        popupWindow.showAsDropDown(anchor, 0, dp(8))
    }

    private fun performLogout() {
        if (shuttingDown) return
        val app = application as SafeBrowserApp
        try { app.markLogoutPending() } catch (e: Exception) {
            Toast.makeText(this, "Could not start logout. Please retry.", Toast.LENGTH_LONG).show()
            return
        }
        shuttingDown = true
        auditSnapshotRunnable?.let { handler.removeCallbacks(it) }
        auditSnapshotRunnable = null
        handler.removeCallbacksAndMessages(null)
        preWarmRunnable = null
        executor.shutdownNow()
        faviconExecutor.shutdownNow()
        domainTracker.stopForLogout()
        enforcerPort?.disconnect()
        enforcerPort = null
        mainGeckoView.releaseSession()
        tabs.forEach { it.session?.close() }
        tabs.clear()
        preWarmedSession?.close()
        preWarmedSession = null
        mediaControls.clear()
        val progress = android.app.AlertDialog.Builder(this)
            .setTitle("Logging out")
            .setMessage("Clearing browser data…")
            .setCancelable(false).create()
        progress.show()
        fun failed(error: Throwable) {
            Log.e(TAG, "Logout cleanup failed", error)
            if (isDestroyed) return
            progress.dismiss()
            android.app.AlertDialog.Builder(this)
                .setTitle("Logout not complete")
                .setMessage("Some data could not be cleared. Browsing remains closed. Retry to finish clearing it.")
                .setCancelable(false)
                .setPositiveButton("Retry") { _, _ -> shuttingDown = false; performLogout() }
                .show()
        }
        try {
            app.clearAllWebDataForLogout().accept({
                Thread {
                    try {
                        check(executor.awaitTermination(35, java.util.concurrent.TimeUnit.SECONDS)) { "Background work did not stop" }
                        check(faviconExecutor.awaitTermination(15, java.util.concurrent.TimeUnit.SECONDS)) { "Favicon work did not stop" }
                        app.clearLocalDataForLogout()
                        runOnUiThread {
                            if (!isDestroyed) { progress.dismiss(); finishAndRemoveTask() }
                        }
                    } catch (e: Exception) { runOnUiThread { failed(e) } }
                }.start()
            }, { error -> runOnUiThread { failed(error ?: IllegalStateException("Web data cleanup failed")) } })
        } catch (e: Exception) { failed(e) }
    }

    private fun loadBlocklist() {
        val cachedDomains = blocklistPrefs.getStringSet("cached_domains", null)
        val cachedKeywords = blocklistPrefs.getStringSet("cached_keywords", null)
        val cachedVideo = blocklistPrefs.getBoolean("cached_video_blocking", true)
        val cachedAudio = blocklistPrefs.getBoolean("cached_audio_blocking", true)
        val cachedDns = blocklistPrefs.getString("cached_dns_filter", "family") ?: "family"
        blockedDomains = if (cachedDomains != null) cachedDomains.toMutableList() else fallbackBlockedDomains.toMutableList()
        blockedKeywords = if (cachedKeywords != null) cachedKeywords.toMutableList() else mutableListOf()
        videoBlocking = cachedVideo
        audioBlocking = cachedAudio
        gamesBlocking = blocklistPrefs.getBoolean("cached_games_blocking", true)
        gameDomains = blocklistPrefs.getStringSet("cached_game_domains", null)?.toList()
        gameUrlPrefixes = blocklistPrefs.getStringSet("cached_game_url_prefixes", emptySet())!!.toList()
        dnsFilter = cachedDns
    }

    private fun saveBlocklist(domains: List<String>, keywords: List<String>, video: Boolean, audio: Boolean, filter: String, shortcuts: List<Shortcut>?) {
        val editor = blocklistPrefs.edit()
            .putStringSet("cached_domains", domains.toSet())
            .putStringSet("cached_keywords", keywords.toSet())
            .putBoolean("cached_video_blocking", video)
            .putBoolean("cached_audio_blocking", audio)
            .putBoolean("cached_full_mute", fullMute)
            .putBoolean("cached_games_blocking", gamesBlocking)
            .putStringSet("cached_game_domains", gameDomains?.toSet())
            .putStringSet("cached_game_url_prefixes", gameUrlPrefixes.toSet())
            .putString("cached_dns_filter", filter)
            
        if (shortcuts != null) {
            editor.putString("cached_shortcuts", gson.toJson(shortcuts))
        }
        
        editor.apply()
    }

    private fun fetchBlocklist() {
        executor.execute {
            try {
                val url = URL(REMOTE_CONFIG_URL)
                val connection = url.openConnection() as HttpURLConnection
                connection.requestMethod = "GET"
                connection.connectTimeout = 15000
                connection.readTimeout = 15000
                connection.setRequestProperty("Accept", "application/json")
                val responseCode = connection.responseCode
                if (responseCode == 200) {
                    val response = connection.inputStream.bufferedReader().use { it.readText() }
                    parseBlocklist(response)
                }
            } catch (e: Exception) {
                Log.e(TAG, "Failed to fetch blocklist", e)
            }
        }
    }

    private fun parseBlocklist(jsonResponse: String) {
        try {
            val config = gson.fromJson(jsonResponse, BlocklistConfig::class.java)
            val raw = org.json.JSONObject(jsonResponse)
            for (key in listOf("video_blocking", "audio_blocking", "games_blocking", "full_mute")) {
                require(!raw.has(key) || raw.get(key) is Boolean) { "Invalid policy flag: $key" }
            }
            for (key in listOf("blocked_domains", "blocked_keywords", "game_domains", "game_url_prefixes")) {
                if (!raw.has(key)) continue
                val values = raw.getJSONArray(key)
                require((0 until values.length()).all { values.get(it) is String }) { "Invalid policy list: $key" }
            }
            val domains = (config.blockedDomains ?: emptyList()).toMutableList()
            val keywords = (config.blockedKeywords ?: emptyList()).toMutableList()
            val video = config.videoBlocking ?: true
            val audio = config.audioBlocking ?: true
            val filter = config.dnsFilter ?: "family"
            require(filter in setOf("family", "adult", "none")) { "Invalid DNS filter" }
            handler.post {
                if (shuttingDown) return@post
                if (config.blockedDomains != null) blockedDomains = domains
                if (config.blockedKeywords != null) blockedKeywords = keywords
                videoBlocking = video
                audioBlocking = audio
                gamesBlocking = config.gamesBlocking ?: true
                gameDomains = config.gameDomains
                gameUrlPrefixes = config.gameUrlPrefixes ?: emptyList()
                applySessionMute()
                if (raw.has("stream_server_url")) {
                    val streamUrl = raw.optString("stream_server_url")
                    if (!streamUrl.isNullOrBlank()) {
                        remoteViewingClient?.updateServerUrl(streamUrl)
                    }
                }

                if (dnsFilter != filter) {
                    (application as SafeBrowserApp).applyDnsFilter(filter)
                    (application as SafeBrowserApp).clearCaches()
                }
                dnsFilter = filter
                saveBlocklist(
                    blockedDomains,
                    blockedKeywords,
                    video,
                    audio,
                    filter,
                    config.shortcuts
                )
                
                // Propagate updated policy to the WebExtension
                runOnUiThread { updateExtensionPolicy() }
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to parse blocklist", e)
        }
    }

    private fun startPeriodicRefresh() {
        refreshRunnable = Runnable {
            fetchBlocklist()
            handler.postDelayed(refreshRunnable!!, REFRESH_INTERVAL_MS)
        }
        handler.postDelayed(refreshRunnable!!, REFRESH_INTERVAL_MS)
    }

    private fun updateExtensionPolicy() {
        if (shuttingDown) return
        val port = enforcerPort ?: return
        try {
            val policyObj = org.json.JSONObject().apply {
                put("blockedDomains", org.json.JSONArray(blockedDomains))
                put("blockedKeywords", org.json.JSONArray(blockedKeywords))
                put("videoBlocking", videoBlocking)
                put("audioBlocking", audioBlocking)
                put("fullMute", fullMute)
                put("gamesBlocking", gamesBlocking)
                gameDomains?.let { put("gameDomains", org.json.JSONArray(it)) }
                put("gameUrlPrefixes", org.json.JSONArray(gameUrlPrefixes))
                put("videoExtensions", org.json.JSONArray(videoExtensions))
                put("audioExtensions", org.json.JSONArray(audioExtensions))
                val whitelist = listOf("accounts.youtube.com", "accounts.google.com")
                put("whitelistedDomains", org.json.JSONArray(whitelist))
            }
            val messageObj = org.json.JSONObject().apply {
                put("type", "POLICY_UPDATE")
                put("revision", ++policyRevision)
                put("policy", policyObj)
            }
            port.postMessage(messageObj)
            Log.d(TAG, "Sent POLICY_UPDATE to extension")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to send policy update to extension", e)
        }
    }

    private fun isBlocked(url: String): Boolean = blockReason(url) != null

    private fun blockReason(url: String): String? {
        if (url.startsWith("about:") && url != "about:blank") return "Internal browser page restricted"
        if (url.startsWith("data:") || url == "about:blank" || url.startsWith("safebrowser:")) return null
        val host = try { Uri.parse(url).host?.lowercase()?.removePrefix("www.") } catch (e: Exception) { null }

        // Whitelist essential authentication/SSO domains that shouldn't be blocked even if their root domain is
        val whitelistDomains = listOf("accounts.youtube.com", "accounts.google.com")
        if (host != null && whitelistDomains.any { it == host || host.endsWith(".$it") }) return null


        val validDomains = blockedDomains.filter { it.isNotBlank() }
        val matchedDomain = if (host != null) validDomains.firstOrNull { raw ->
                val d = raw.lowercase().removePrefix("www.")
                host == d || host.endsWith(".$d")
            } else null
        if (matchedDomain != null) return "Domain rule: $matchedDomain"

        val validKeywords = blockedKeywords.filter { it.isNotBlank() }
        // Query strings can contain opaque login tokens; match navigation host/path only.
        val keywordTarget = try {
            val parsed = Uri.parse(url)
            ((parsed.host ?: "") + (parsed.encodedPath ?: "")).lowercase()
        } catch (_: Exception) { "" }
        val keyword = validKeywords.firstOrNull { keywordTarget.contains(it.lowercase()) }
        if (keyword != null) return "Keyword rule: $keyword"
        
        if (isBlockedMedia(url, null, null)) return "Audio/video file rule"
        return null
    }

    private fun isBlockedMedia(url: String, mime: String?, filename: String?): Boolean {
        val type = mime?.substringBefore(';')?.trim()?.lowercase().orEmpty()
        val path = Uri.parse(url).path?.lowercase().orEmpty()
        val name = filename?.lowercase().orEmpty()
        if (audioBlocking && (type.startsWith("audio/") || audioExtensions.any { path.endsWith(it) || name.endsWith(it) })) return true
        if (videoBlocking && (type.startsWith("video/") || videoExtensions.any { path.endsWith(it) || name.endsWith(it) })) return true
        return (audioBlocking || videoBlocking) && type in setOf("application/vnd.apple.mpegurl", "application/x-mpegurl", "application/dash+xml", "application/ogg")
    }

    private fun getBlockedHtml(url: String): String {
        // Display only the hostname, never OAuth query tokens or private URL paths.
        val domain = try { Uri.parse(url).host.orEmpty() } catch (_: Exception) { "" }
        val reason = blockReason(url) ?: "Navigation policy changed; try reloading"
        val safeDomain = android.text.TextUtils.htmlEncode(domain.ifEmpty { "Internal browser page" })
        val safeReason = android.text.TextUtils.htmlEncode(reason)
        val requestLink = if (domain.isNotEmpty())
            "<a href=\"safebrowser://unblock?domain=${Uri.encode(domain)}\">Request Unblock</a>" else ""
        return """
            <html><head><meta name="viewport" content="width=device-width, initial-scale=1">
            <title>Access Blocked</title><style>
            body{font-family:Arial,sans-serif;text-align:center;padding:60px 20px;background:#f5f5f5}
            h1{color:#d32f2f}p{overflow-wrap:anywhere}a{display:inline-block;margin:10px;padding:12px;background:#1976d2;color:white;border-radius:4px}
            </style></head><body><h1>Access Blocked</h1>
            <p><strong>$safeDomain</strong></p><p>$safeReason</p>
            <p>A browser policy blocked this navigation. During sign-in, this may be a redirected website.</p>
            <a href="https://www.google.com">Go back to Google</a>$requestLink
            </body></html>
        """.trimIndent()
    }

    private fun findTabFor(session: GeckoSession): TabData? {
        return tabs.find { it.session === session }
    }

    inner class SafeNavigationDelegate : GeckoSession.NavigationDelegate {
        override fun onNewSession(session: GeckoSession, uri: String): GeckoResult<GeckoSession> {
            val result = GeckoResult<GeckoSession>()
            
            handler.post {
                val tabId = tabCounter.incrementAndGet()
                
                // Create unopened session
                val newSession = createSession(false)
                
                val tabData = TabData(id = tabId, url = uri, title = "New Tab", session = newSession)
                tabs.add(tabData)
                switchToTab(tabId)
                
                result.complete(newSession)
            }
            return result
        }

        override fun onLoadRequest(session: GeckoSession, request: GeckoSession.NavigationDelegate.LoadRequest): GeckoResult<AllowOrDeny> {
            if (shuttingDown) return GeckoResult.fromValue(AllowOrDeny.DENY)
            val url = request.uri
            Log.d(TAG, "onLoadRequest: $url")
            
            val uri = Uri.parse(url)
            if (uri.scheme != "http" && uri.scheme != "https" && uri.scheme != "safebrowser" && uri.scheme != "data" && uri.scheme != "about" && uri.scheme != "blob") {
                if (audioBlocking || videoBlocking || gamesBlocking) return GeckoResult.fromValue(AllowOrDeny.DENY)
                try {
                    val intent = Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
                    if (packageManager.resolveActivity(intent, 0) != null) {
                        startActivity(intent)
                        return GeckoResult.fromValue(AllowOrDeny.DENY)
                    } else {
                        val fallbackUrl = intent.getStringExtra("browser_fallback_url")
                        if (fallbackUrl != null) {
                            session.load(GeckoSession.Loader().uri(fallbackUrl))
                            return GeckoResult.fromValue(AllowOrDeny.DENY)
                        }
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to parse or start intent: $url", e)
                }
            }

            if (url.startsWith("safebrowser://unblock?domain=")) {
                val domain = android.net.Uri.parse(url).getQueryParameter("domain")
                if (domain != null) {
                    handler.post { showUnblockRequestModal(domain) }
                }
                return GeckoResult.fromValue(AllowOrDeny.DENY)
            }
            if (url.startsWith("safebrowser://search?q=")) {
                val query = android.net.Uri.parse(url).getQueryParameter("q") ?: ""
                session.load(GeckoSession.Loader().uri("https://www.google.com/search?q=" + android.net.Uri.encode(query)))
                return GeckoResult.fromValue(AllowOrDeny.DENY)
            }
            if (isBlocked(url)) {
                val tab = findTabFor(session)
                if (tab != null) {
                    handler.post { tab.intendedUrl = url }
                }
                session.load(GeckoSession.Loader().data(getBlockedHtml(url).toByteArray(), "text/html"))
                return GeckoResult.fromValue(AllowOrDeny.DENY)
            }
            
            val tab = findTabFor(session)
            if (tab != null) {
                handler.post {
                    tab.isLoading = true
                    if (tab.id == activeTabId) setLoadingState(true)
                }
            }
            return GeckoResult.fromValue(AllowOrDeny.ALLOW)
        }

        override fun onLoadError(session: GeckoSession, uri: String?, error: org.mozilla.geckoview.WebRequestError): GeckoResult<String> {
            Log.e(TAG, "onLoadError: $uri, error: $error")
            
            val tab = findTabFor(session)
            if (tab != null) {
                handler.post {
                    tab.isLoading = false
                    if (tab.id == activeTabId) setLoadingState(false)
                }
            }
            
            val detail = if (dnsFilter != "none" && error.code == org.mozilla.geckoview.WebRequestError.ERROR_UNKNOWN_HOST)
                "The site could not be resolved or was blocked by the DNS filter. Filtered DNS is required; ordinary DNS fallback is disabled. Retry when the connection is available."
                else error.toString()
            val errorHtml = getErrorHtml(detail)
            val base64 = android.util.Base64.encodeToString(errorHtml.toByteArray(), android.util.Base64.NO_PADDING or android.util.Base64.NO_WRAP)
            return GeckoResult.fromValue("data:text/html;base64,$base64")
        }

        @Suppress("DEPRECATION")
        override fun onLocationChange(session: GeckoSession, url: String?, perms: List<GeckoSession.PermissionDelegate.ContentPermission>, hasUserGesture: Boolean) {
            Log.d(TAG, "onLocationChange: $url")
            val tab = findTabFor(session) ?: return
            handler.post {
                tab.url = url ?: ""
                if (url != null && !url.startsWith("data:") && url != "about:blank") {
                    tab.intendedUrl = url
                    remoteViewingClient?.recordBrowsingHistory(url, tab.title)
                    
                    val newHost = try { Uri.parse(url).host } catch(e: Exception) { null }
                    if (newHost != null && newHost != tab.lastFaviconHost) {
                        tab.lastFaviconHost = newHost
                        faviconExecutor.execute {
                            var connection: HttpURLConnection? = null
                            try {
                                val faviconUrl = "https://www.google.com/s2/favicons?domain=$newHost&sz=64"
                                connection = java.net.URL(faviconUrl).openConnection() as HttpURLConnection
                                connection.connectTimeout = 5000
                                connection.readTimeout = 5000
                                val bitmap = connection.inputStream.use { android.graphics.BitmapFactory.decodeStream(it) }
                                handler.post {
                                    if (!shuttingDown && tabs.any { it === tab } && tab.lastFaviconHost == newHost) {
                                        tab.favicon = bitmap
                                        updateTabUI()
                                    }
                                }
                            } catch (e: Exception) { }
                            finally { connection?.disconnect() }
                        }
                    }
                }
                if (tab.id == activeTabId) {
                    updateAddressBarDisplay()
                }
            }
        }
    }

    inner class SafeProgressDelegate : GeckoSession.ProgressDelegate {
        override fun onPageStart(session: GeckoSession, url: String) {
            Log.d(TAG, "onPageStart: $url")
            val tab = findTabFor(session) ?: return
            handler.post {
                if (url.startsWith("data:") || tab.intendedUrl == "safebrowser://ntp") {
                    return@post
                }
                
                tab.isLoading = true
                tab.url = url
                tab.progress = 5
                
                if (tab.id == activeTabId) {
                    auditSnapshotRunnable?.let { r -> handler.removeCallbacks(r) }
                    auditSnapshotRunnable = null
                    setLoadingState(true)
                    updateAddressBarDisplay()
                }
            }
        }

        override fun onPageStop(session: GeckoSession, success: Boolean) {
            Log.d(TAG, "onPageStop: success=$success")
            val tab = findTabFor(session) ?: return
            handler.post {
                tab.isLoading = false
                tab.progress = 100
                updateTabUI()
                
                if (success && tab.url.isNotBlank() && !tab.url.startsWith("data:") && tab.intendedUrl != "safebrowser://ntp") {
                    SessionHistoryManager.add(tab.url, tab.title)
                    domainTracker.trackDomain(tab.url, tab.title, "")
                    remoteViewingClient?.recordBrowsingHistory(tab.url, tab.title)
                }
                
                if (tab.id == activeTabId) {
                    if (remoteViewingClient?.connectionState != RemoteViewingClient.ConnectionState.CONNECTED && isLocalGameDetection(tab.url, tab.title)) {
                        handleAiViolationEnforcement(
                            category = "GAMING",
                            url = tab.url,
                            reason = "Prohibited online game detected and terminated by on-device edge proctor while offline.",
                            fineAmount = "₹750"
                        )
                    } else if (success && tab.url.isNotBlank() && !tab.url.startsWith("data:") && tab.lastAuditedUrl != tab.url) {
                        scheduleAuditSnapshot(tab)
                    }
                    setLoadingState(false)
                    // Satisfying finish animation
                    progressAnimator?.cancel()
                    progressAnimator = android.animation.ObjectAnimator.ofInt(progressBar, "progress", progressBar.progress, 100).apply {
                        duration = 150
                        addListener(object : android.animation.AnimatorListenerAdapter() {
                            override fun onAnimationEnd(animation: android.animation.Animator) {
                                progressBar.animate().alpha(0f).setDuration(200).setStartDelay(100).withEndAction {
                                    progressBar.visibility = View.GONE
                                }.start()
                            }
                        })
                        start()
                    }
                }
            }
        }
        
        override fun onProgressChange(session: GeckoSession, progress: Int) {
            val tab = findTabFor(session) ?: return
            tab.progress = progress
            if (tab.id == activeTabId) {
                handler.post {
                    if (progress > progressBar.progress) {
                        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.N) {
                            progressBar.setProgress(progress, true)
                        } else {
                            progressBar.progress = progress
                        }
                    }
                }
            }
        }
    }

    inner class SafePermissionDelegate : GeckoSession.PermissionDelegate {
        override fun onAndroidPermissionsRequest(
            session: GeckoSession,
            permissions: Array<String>?,
            callback: GeckoSession.PermissionDelegate.Callback
        ) {
            // Never claim Android permission was granted before Android has returned a result.
            if (permissions.orEmpty().all { checkSelfPermission(it) == android.content.pm.PackageManager.PERMISSION_GRANTED }) callback.grant()
            else callback.reject()
        }

        override fun onContentPermissionRequest(
            session: GeckoSession,
            perm: GeckoSession.PermissionDelegate.ContentPermission
        ): GeckoResult<Int> {
            // Allow storage access / persistent storage for logged-in web apps (e.g., ChatGPT, Google),
            // while denying intrusive permissions (notifications, geolocation, DRM, autoplay).
            return when (perm.permission) {
                GeckoSession.PermissionDelegate.PERMISSION_STORAGE_ACCESS,
                GeckoSession.PermissionDelegate.PERMISSION_PERSISTENT_STORAGE ->
                    GeckoResult.fromValue(GeckoSession.PermissionDelegate.ContentPermission.VALUE_ALLOW)
                else ->
                    GeckoResult.fromValue(GeckoSession.PermissionDelegate.ContentPermission.VALUE_DENY)
            }
        }

        override fun onMediaPermissionRequest(
            session: GeckoSession,
            uri: String,
            video: Array<GeckoSession.PermissionDelegate.MediaSource>?,
            audio: Array<GeckoSession.PermissionDelegate.MediaSource>?,
            callback: GeckoSession.PermissionDelegate.MediaCallback
        ) {
            val hasVideo = !video.isNullOrEmpty()
            val hasAudio = !audio.isNullOrEmpty()
            if ((hasVideo && videoBlocking) || (hasAudio && audioBlocking)) {
                callback.reject()
                return
            }
            
            val message = buildString {
                append(uri)
                append(" wants to use your ")
                if (hasVideo && hasAudio) append("camera and microphone")
                else if (hasVideo) append("camera")
                else if (hasAudio) append("microphone")
            }

            android.app.AlertDialog.Builder(this@MainActivity)
                .setTitle("Permission Request")
                .setMessage(message)
                .setPositiveButton("Allow") { _, _ ->
                    val vidSource = if (hasVideo) video!![0] else null
                    val audSource = if (hasAudio) audio!![0] else null
                    callback.grant(vidSource, audSource)
                }
                .setNegativeButton("Deny") { _, _ ->
                    callback.reject()
                }
                .setCancelable(false)
                .show()
        }
    }

    inner class SafePromptDelegate : GeckoSession.PromptDelegate {
        override fun onAlertPrompt(session: GeckoSession, prompt: GeckoSession.PromptDelegate.AlertPrompt): GeckoResult<GeckoSession.PromptDelegate.PromptResponse> {
            val result = GeckoResult<GeckoSession.PromptDelegate.PromptResponse>()
            android.app.AlertDialog.Builder(this@MainActivity)
                .setTitle(prompt.title)
                .setMessage(prompt.message)
                .setPositiveButton(android.R.string.ok) { _, _ ->
                    result.complete(prompt.dismiss())
                }
                .setOnCancelListener {
                    result.complete(prompt.dismiss())
                }
                .show()
            return result
        }

        override fun onButtonPrompt(session: GeckoSession, prompt: GeckoSession.PromptDelegate.ButtonPrompt): GeckoResult<GeckoSession.PromptDelegate.PromptResponse> {
            val result = GeckoResult<GeckoSession.PromptDelegate.PromptResponse>()
            android.app.AlertDialog.Builder(this@MainActivity)
                .setTitle(prompt.title)
                .setMessage(prompt.message)
                .setPositiveButton(android.R.string.ok) { _, _ ->
                    result.complete(prompt.confirm(org.mozilla.geckoview.GeckoSession.PromptDelegate.ButtonPrompt.Type.POSITIVE))
                }
                .setNegativeButton(android.R.string.cancel) { _, _ ->
                    result.complete(prompt.dismiss())
                }
                .setOnCancelListener {
                    result.complete(prompt.dismiss())
                }
                .show()
            return result
        }

        override fun onChoicePrompt(session: GeckoSession, prompt: GeckoSession.PromptDelegate.ChoicePrompt): GeckoResult<GeckoSession.PromptDelegate.PromptResponse> {
            val result = GeckoResult<GeckoSession.PromptDelegate.PromptResponse>()
            val items = prompt.choices.map { it.label }.toTypedArray()
            android.app.AlertDialog.Builder(this@MainActivity)
                .setTitle(prompt.title)
                .setItems(items) { _, which ->
                    result.complete(prompt.confirm(prompt.choices[which]))
                }
                .setOnCancelListener {
                    result.complete(prompt.dismiss())
                }
                .show()
            return result
        }

        override fun onDateTimePrompt(
            session: GeckoSession,
            prompt: GeckoSession.PromptDelegate.DateTimePrompt
        ): GeckoResult<GeckoSession.PromptDelegate.PromptResponse> {
            val result = GeckoResult<GeckoSession.PromptDelegate.PromptResponse>()
            val c = java.util.Calendar.getInstance()
            val type = prompt.type
            
            if (type == GeckoSession.PromptDelegate.DateTimePrompt.Type.DATE || 
                type == GeckoSession.PromptDelegate.DateTimePrompt.Type.MONTH ||
                type == GeckoSession.PromptDelegate.DateTimePrompt.Type.WEEK) {
                if (!prompt.defaultValue.isNullOrEmpty()) {
                    try {
                        val parts = prompt.defaultValue!!.split("-")
                        if (parts.size >= 3) {
                            c.set(parts[0].toInt(), parts[1].toInt() - 1, parts[2].toInt())
                        } else if (parts.size == 2) {
                            c.set(parts[0].toInt(), parts[1].toInt() - 1, 1)
                        }
                    } catch (e: Exception) {}
                }
                android.app.DatePickerDialog(
                    this@MainActivity,
                    { _, year, month, dayOfMonth ->
                        val y = year.toString().padStart(4, '0')
                        val m = (month + 1).toString().padStart(2, '0')
                        val d = dayOfMonth.toString().padStart(2, '0')
                        val dateStr = if (type == GeckoSession.PromptDelegate.DateTimePrompt.Type.MONTH) {
                            "$y-$m"
                        } else {
                            "$y-$m-$d"
                        }
                        result.complete(prompt.confirm(dateStr))
                    },
                    c.get(java.util.Calendar.YEAR),
                    c.get(java.util.Calendar.MONTH),
                    c.get(java.util.Calendar.DAY_OF_MONTH)
                ).apply {
                    setOnCancelListener { result.complete(prompt.dismiss()) }
                    show()
                }
            } else if (type == GeckoSession.PromptDelegate.DateTimePrompt.Type.TIME) {
                if (!prompt.defaultValue.isNullOrEmpty()) {
                    try {
                        val parts = prompt.defaultValue!!.split(":")
                        if (parts.size >= 2) {
                            c.set(java.util.Calendar.HOUR_OF_DAY, parts[0].toInt())
                            c.set(java.util.Calendar.MINUTE, parts[1].toInt())
                        }
                    } catch (e: Exception) {}
                }
                android.app.TimePickerDialog(
                    this@MainActivity,
                    { _, hourOfDay, minute ->
                        val h = hourOfDay.toString().padStart(2, '0')
                        val min = minute.toString().padStart(2, '0')
                        result.complete(prompt.confirm("$h:$min"))
                    },
                    c.get(java.util.Calendar.HOUR_OF_DAY),
                    c.get(java.util.Calendar.MINUTE),
                    true
                ).apply {
                    setOnCancelListener { result.complete(prompt.dismiss()) }
                    show()
                }
            } else if (type == GeckoSession.PromptDelegate.DateTimePrompt.Type.DATETIME_LOCAL) {
                android.app.DatePickerDialog(
                    this@MainActivity,
                    { _, year, month, dayOfMonth ->
                        android.app.TimePickerDialog(
                            this@MainActivity,
                            { _, hourOfDay, minute ->
                                val y = year.toString().padStart(4, '0')
                                val m = (month + 1).toString().padStart(2, '0')
                                val d = dayOfMonth.toString().padStart(2, '0')
                                val h = hourOfDay.toString().padStart(2, '0')
                                val min = minute.toString().padStart(2, '0')
                                result.complete(prompt.confirm("${y}-${m}-${d}T${h}:${min}"))
                            },
                            c.get(java.util.Calendar.HOUR_OF_DAY),
                            c.get(java.util.Calendar.MINUTE),
                            true
                        ).apply {
                            setOnCancelListener { result.complete(prompt.dismiss()) }
                            show()
                        }
                    },
                    c.get(java.util.Calendar.YEAR),
                    c.get(java.util.Calendar.MONTH),
                    c.get(java.util.Calendar.DAY_OF_MONTH)
                ).apply {
                    setOnCancelListener { result.complete(prompt.dismiss()) }
                    show()
                }
            } else {
                result.complete(prompt.dismiss())
            }
            return result
        }

        override fun onFilePrompt(
            session: GeckoSession,
            prompt: GeckoSession.PromptDelegate.FilePrompt
        ): GeckoResult<GeckoSession.PromptDelegate.PromptResponse>? {
            Log.d(TAG, "onFilePrompt: type=${prompt.type} mimeTypes=${prompt.mimeTypes?.joinToString()}")
            if (shuttingDown || filePromptCallback != null || fileUploadInProgress) {
                return GeckoResult.fromValue(prompt.dismiss())
            }
            val result = GeckoResult<GeckoSession.PromptDelegate.PromptResponse>()
            filePromptCallback = result
            filePromptDelegate = prompt
            
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                type = "*/*"
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addCategory(Intent.CATEGORY_OPENABLE)
                val mimeTypes = prompt.mimeTypes.orEmpty().mapNotNull { accept ->
                    val value = accept.trim().lowercase(java.util.Locale.ROOT)
                    if (value.startsWith(".")) {
                        android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(value.drop(1))
                    } else value.takeIf { it.contains("/") }
                }.distinct().toTypedArray()
                if (mimeTypes.isNotEmpty()) putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes)
                if (prompt.type == GeckoSession.PromptDelegate.FilePrompt.Type.MULTIPLE) {
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }
            }
            
            try {
                filePickerLauncher.launch(intent)
            } catch (e: Exception) {
                Log.e(TAG, "File picker launch failed", e)
                result.complete(prompt.dismiss())
                filePromptCallback = null
                filePromptDelegate = null
                Toast.makeText(this@MainActivity, "No file picker is available on this device", Toast.LENGTH_LONG).show()
            }

            return result
        }
    }

    inner class SafeHistoryDelegate : GeckoSession.HistoryDelegate {
        override fun onHistoryStateChange(session: GeckoSession, historyList: GeckoSession.HistoryDelegate.HistoryList) {
            val tab = findTabFor(session) ?: return
            handler.post {
                tab.canGoBack = historyList.currentIndex > 0
                tab.canGoForward = historyList.currentIndex < historyList.size - 1
                if (tab.id == activeTabId) {
                    updateNavButtons()
                }
            }
        }
    }

    inner class SafeScrollDelegate : GeckoSession.ScrollDelegate {
        override fun onScrollChanged(session: GeckoSession, scrollX: Int, scrollY: Int) {
            val tab = findTabFor(session) ?: return
            tab.scrollY = scrollY
        }
    }

    inner class SafeMediaSessionDelegate : org.mozilla.geckoview.MediaSession.Delegate {
        override fun onActivated(session: GeckoSession, mediaSession: org.mozilla.geckoview.MediaSession) {
            val tab = findTabFor(session)
            tab?.mediaSession = mediaSession
            mediaSession.muteAudio(soundMuted)
            if (audioBlocking && videoBlocking) mediaSession.pause()
        }
        
        override fun onPlay(session: GeckoSession, mediaSession: org.mozilla.geckoview.MediaSession) {
            val tab = findTabFor(session)
            tab?.mediaSession = mediaSession
            mediaSession.muteAudio(soundMuted)
            if (audioBlocking && videoBlocking) mediaSession.pause()
        }
    }

    private fun showUnblockRequestModal(domain: String) {
        android.app.AlertDialog.Builder(this@MainActivity)
            .setTitle("Request Unblock")
            .setMessage("Are you sure you want to request your administrator to unblock $domain?")
            .setPositiveButton("Request") { _, _ ->
                Thread {
                    try {
                        val url = URL(REMOTE_CONFIG_URL.replace("/api/config", "/api/unblock"))
                        val conn = url.openConnection() as HttpURLConnection
                        conn.requestMethod = "POST"
                        conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                        conn.doOutput = true
                        conn.outputStream.use { os ->
                            val input = "{\"domain\":\"$domain\"}"
                            os.write(input.toByteArray(Charsets.UTF_8))
                        }
                        val responseCode = conn.responseCode
                        handler.post {
                            if (responseCode == 200) {
                                Toast.makeText(this@MainActivity, "Unblock request sent for $domain", Toast.LENGTH_SHORT).show()
                            } else {
                                Toast.makeText(this@MainActivity, "Failed to send request", Toast.LENGTH_SHORT).show()
                            }
                        }
                    } catch (e: Exception) {
                        e.printStackTrace()
                        handler.post {
                            Toast.makeText(this@MainActivity, "Error sending request", Toast.LENGTH_SHORT).show()
                        }
                    }
                }.start()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    inner class SafeContentDelegate : GeckoSession.ContentDelegate {
        override fun onTitleChange(session: GeckoSession, title: String?) {
            Log.d(TAG, "onTitleChange: $title")
            val tab = findTabFor(session) ?: return
            handler.post {
                tab.title = title ?: ""
                updateTabUI()
                if (tab.url.isNotBlank() && !title.isNullOrBlank()) {
                    remoteViewingClient?.updateBrowsingHistoryTitle(tab.url, title)
                }
            }
        }

        override fun onFullScreen(session: GeckoSession, fullScreen: Boolean) {
            handler.post {
                if (fullScreen) {
                    toolbar.visibility = View.GONE
                    @Suppress("DEPRECATION")
                    window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_FULLSCREEN
                            or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY)
                } else {
                    toolbar.visibility = View.VISIBLE
                    @Suppress("DEPRECATION")
                    window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                }
            }
        }

        override fun onCloseRequest(session: GeckoSession) {
            val tab = findTabFor(session) ?: return
            handler.post {
                closeTab(tab.id)
            }
        }
        
        override fun onCrash(session: GeckoSession) {
            val tab = findTabFor(session) ?: return
            Log.w(TAG, "GeckoSession crashed for tab ${tab.id}")
            handler.post {
                if (tab.id == activeTabId) {
                    recreateTabSession(tab)
                } else {
                    tab.needsReload = true
                }
            }
        }

        override fun onKill(session: GeckoSession) {
            onCrash(session)
        }

        override fun onSlowScript(session: GeckoSession, scriptFileName: String): GeckoResult<org.mozilla.geckoview.SlowScriptResponse> {
            Log.w(TAG, "Allowing slow page script to continue: $scriptFileName")
            return GeckoResult.fromValue(org.mozilla.geckoview.SlowScriptResponse.CONTINUE)
        }
        
        override fun onExternalResponse(session: GeckoSession, response: WebResponse) {
            val url = response.uri
            val mimeType = response.headers["Content-Type"]?.substringBefore(";")
            val disposition = response.headers["Content-Disposition"]
            startDownload(url, disposition, mimeType, response.body)
        }
    }

    override fun onDestroy() {
        shuttingDown = true
        auditSnapshotRunnable?.let { handler.removeCallbacks(it) }
        auditSnapshotRunnable = null
        handler.removeCallbacksAndMessages(null)
        preWarmRunnable = null
        faviconExecutor.shutdownNow()
        adminReceiver?.let { unregisterReceiver(it) }
        adminReceiver = null
        pixelCopyCapturer?.stop()
        remoteViewingClient?.stop()
        super.onDestroy()
        refreshRunnable?.let { handler.removeCallbacks(it) }
        loadWatchdogRunnable?.let { handler.removeCallbacks(it) }
        executor.shutdown()
        enforcerPort?.disconnect()
        enforcerPort = null
        mainGeckoView.releaseSession()
        for (tab in tabs) {
            tab.session?.close()
        }
        tabs.clear()
        mediaControls.clear()
        preWarmedSession?.close()
        preWarmedSession = null
    }
    private var adminReceiver: BroadcastReceiver? = null

    private fun initRemoteViewing() {
        remoteViewingClient = RemoteViewingClient(
            context = this,
            identityManager = deviceIdentityManager,
            config = streamConfig,
            statusListener = object : RemoteViewingClient.StatusListener {
                override fun onConnectionStateChanged(state: RemoteViewingClient.ConnectionState, message: String?) {
                    Log.d(TAG, "RemoteViewing state: $state ($message)")
                    if (state != RemoteViewingClient.ConnectionState.CONNECTED) {
                        // Pause capturing completely when server is offline to save battery
                        pixelCopyCapturer?.pause()
                    }
                }
            },
            commandListener = object : RemoteViewingClient.CommandListener {
                override fun onLockScreen(message: String?) {
                    showLockScreen(message)
                }

                override fun onUnlockScreen() {
                    hideLockScreen()
                }

                override fun onShowMessage(title: String?, message: String) {
                    showCustomPopup(title, message)
                }

                override fun onOpenTab(url: String) {
                    createNewTab(url)
                }

                override fun onCloseActiveTab() {
                    if (activeTabId != -1) {
                        if (tabs.size > 1) {
                            closeTab(activeTabId)
                        } else {
                            loadUrlInActiveTab("about:blank")
                        }
                    }
                }

                override fun onPowerModeChanged(mode: String, fps: Int?) {
                    Log.i(TAG, "Remote power mode: $mode (fps=$fps)")
                    currentPowerMode = mode
                    when (mode) {
                        "focus" -> {
                            val targetFps = fps ?: 8
                            streamConfig.targetFps = targetFps
                            pixelCopyCapturer?.setTargetFps(targetFps)
                        }
                        "grid" -> {
                            val targetFps = fps ?: 1
                            streamConfig.targetFps = targetFps
                            pixelCopyCapturer?.setTargetFps(targetFps)
                        }
                        "standby", "idle", "pause" -> {
                            pixelCopyCapturer?.pause()
                        }
                    }
                }

                override fun onForceLogout(reason: String) {
                    Log.i(TAG, "Remote force logout received: $reason")
                    if (isDeviceLocked) {
                        hideLockScreen()
                    }
                    performStudentLogout()
                    showCustomPopup("Institutional Notice", reason)
                    showLoginOverlay(reason)
                }

                override fun onAccountSuspended(reason: String) {
                    Log.w(TAG, "Account suspension received: $reason")
                    if (isDeviceLocked) {
                        hideLockScreen()
                    }
                    performStudentLogout()
                    showCustomPopup(
                        "🚫 ACCOUNT SUSPENDED",
                        "Your institutional account has been suspended by the administrator.\n\nReason: $reason\n\nYou cannot access workstations while your account is suspended. Please contact the administrator."
                    )
                    showLoginOverlay("ACCOUNT SUSPENDED: $reason")
                }

                override fun onAiViolationEnforced(category: String, url: String, reason: String, fineAmount: String) {
                    Log.w(TAG, "AI violation enforced: $category on $url ($fineAmount)")
                    handleAiViolationEnforcement(category, url, reason, fineAmount)
                }

                override fun onLockTab() {
                    Log.i(TAG, "Command received: lock active tab")
                    lockActiveTab()
                }

                override fun onUnlockTab() {
                    Log.i(TAG, "Command received: unlock active tab")
                    unlockActiveTab()
                }

                override fun onLockAllTabs() {
                    Log.i(TAG, "Command received: lock all tabs")
                    lockAllTabs()
                }

                override fun onUnlockAllTabs() {
                    Log.i(TAG, "Command received: unlock all tabs")
                    unlockAllTabs()
                }

                override fun onCheckAppUpdate() {
                    Log.i(TAG, "Command received: check app update")
                    checkForAppUpdate(manualCheck = true)
                }
            }
        )

        pixelCopyCapturer = PixelCopyScreenCapturer(
            activity = this,
            config = streamConfig
        ) { jpegBytes, width, height, timestamp ->
            remoteViewingClient?.sendFrame(jpegBytes, width, height, timestamp)
        }

        pixelCopyCapturer?.start(startPaused = true)
        remoteViewingClient?.start()

        // Administrative broadcast receiver: allows IT admins to configure server URL via ADB/MDM
        // Usage: adb shell am broadcast -a com.yourcompany.safebrowser.SET_STREAM_SERVER --es url "ws://192.168.1.200:38840/ws"
        val filter = IntentFilter("com.yourcompany.safebrowser.SET_STREAM_SERVER")
        adminReceiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                val newUrl = intent?.getStringExtra("url")
                if (!newUrl.isNullOrBlank()) {
                    Log.i(TAG, "Administrative server URL update received via broadcast: $newUrl")
                    remoteViewingClient?.updateServerUrl(newUrl)
                }
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(adminReceiver, filter, Context.RECEIVER_EXPORTED)
        } else {
            registerReceiver(adminReceiver, filter)
        }
    }

    private fun setupLockOverlay() {
        if (lockOverlay != null) return
        lockOverlay = FrameLayout(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#F50F1117")) // 96% dark glass overlay
            isClickable = true
            isFocusable = true
            elevation = dp(100).toFloat()
            visibility = View.GONE

            val content = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                layoutParams = FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
                )
                setPadding(dp(36), dp(36), dp(36), dp(36))
            }

            val iconView = TextView(this@MainActivity).apply {
                text = "🔒"
                textSize = 64f
                gravity = Gravity.CENTER
                setPadding(0, 0, 0, dp(16))
            }
            content.addView(iconView)

            val titleView = TextView(this@MainActivity).apply {
                text = "Device Screen Locked"
                textSize = 26f
                setTextColor(Color.WHITE)
                typeface = android.graphics.Typeface.DEFAULT_BOLD
                gravity = Gravity.CENTER
                setPadding(0, 0, 0, dp(12))
            }
            content.addView(titleView)

            val msgView = TextView(this@MainActivity).apply {
                tag = "lock_message"
                text = "This device screen has been locked by the administrator."
                textSize = 16f
                setTextColor(Color.parseColor("#E5E7EB"))
                gravity = Gravity.CENTER
                setPadding(0, 0, 0, dp(24))
            }
            content.addView(msgView)

            val infoTag = TextView(this@MainActivity).apply {
                text = "${deviceIdentityManager.tabletName} • ${deviceIdentityManager.deviceId}"
                textSize = 12f
                setTextColor(Color.parseColor("#9CA3AF"))
                gravity = Gravity.CENTER
            }
            content.addView(infoTag)

            addView(content)
        }

        (window.decorView as? ViewGroup)?.addView(lockOverlay)
    }

    private fun showLockScreen(message: String?) {
        setupLockOverlay()
        isDeviceLocked = true
        val lockMsg = if (!message.isNullOrBlank()) message else "This device screen has been locked by the administrator."
        lockOverlay?.findViewWithTag<TextView>("lock_message")?.text = lockMsg
        lockOverlay?.bringToFront()
        lockOverlay?.visibility = View.VISIBLE
        prefs.edit()
            .putBoolean("is_device_locked", true)
            .putString("device_lock_message", lockMsg)
            .apply()
        remoteViewingClient?.setLockedState(true)
    }

    private fun hideLockScreen() {
        isDeviceLocked = false
        lockOverlay?.visibility = View.GONE
        prefs.edit()
            .putBoolean("is_device_locked", false)
            .remove("device_lock_message")
            .apply()
        remoteViewingClient?.setLockedState(false)
    }

    private fun showCustomPopup(title: String?, message: String) {
        android.app.AlertDialog.Builder(this)
            .setTitle(if (!title.isNullOrBlank()) title else "System Announcement")
            .setMessage(message)
            .setPositiveButton("Understood", null)
            .setCancelable(false)
            .show()
    }

    private fun handleAiViolationEnforcement(category: String, url: String, reason: String, fineAmount: String) {
        val targetTab = tabs.find { it.url == url } ?: getActiveTab()
        if (targetTab != null) {
            targetTab.lastAuditedUrl = null
            if (tabs.size > 1) {
                closeTab(targetTab.id)
            } else {
                loadUrlInActiveTab(streamConfig.getNoticeBoardUrl())
            }
        }

        try {
            val vibrator = getSystemService(Context.VIBRATOR_SERVICE) as? android.os.Vibrator
            vibrator?.vibrate(android.os.VibrationEffect.createOneShot(500, android.os.VibrationEffect.DEFAULT_AMPLITUDE))
        } catch (_: Exception) {}

        android.app.AlertDialog.Builder(this)
            .setTitle("🚨 PROHIBITED GAME TERMINATED BY AI")
            .setMessage(
                "An unauthorized game was detected on your device by the campus AI visual proctor.\n\n" +
                "📌 Policy Infraction: $category Violation\n" +
                "🔍 AI Verdict: $reason\n\n" +
                "⚖️ Disciplinary Action:\n" +
                "• The violating game tab was closed automatically.\n" +
                "• Infraction recorded in the campus disciplinary register.\n" +
                "• Mandatory penalty issued: $fineAmount\n\n" +
                "Workstations are strictly reserved for academic instruction. Repeated infractions will trigger device lockout."
            )
            .setPositiveButton("I Understand & Acknowledge", null)
            .setCancelable(false)
            .show()
    }

    private fun isLocalGameDetection(url: String, title: String): Boolean {
        val combined = "$url $title".lowercase()
        return combined.contains("slope") ||
               combined.contains("roblox") ||
               combined.contains("minecraft") ||
               combined.contains("crazygames") ||
               combined.contains("poki.com") ||
               combined.contains("krunker") ||
               combined.contains("1v1.lol") ||
               combined.contains("surviv.io") ||
               combined.contains("paper.io") ||
               combined.contains("unblocked-games") ||
               combined.contains("unblockedgames") ||
               combined.contains("freegames") ||
               combined.contains("online-games") ||
               (combined.contains("/game") && (combined.contains("play") || combined.contains("3d")))
    }

    private fun scheduleAuditSnapshot(tab: TabData) {
        auditSnapshotRunnable?.let { handler.removeCallbacks(it) }
        auditSnapshotRunnable = null

        val targetUrl = tab.url
        val targetTitle = tab.title

        if (targetUrl.isBlank() || 
            targetUrl.startsWith("data:") || 
            targetUrl.startsWith("safebrowser:") || 
            targetUrl == "about:blank" || 
            targetUrl.contains("/notice-board")) {
            return
        }

        // Only after 10s when a URL is used - NO looping
        if (tab.lastAuditedUrl == targetUrl) {
            return
        }

        if (remoteViewingClient?.isUrlLegalized(targetUrl) == true) {
            Log.i(TAG, "Destination is legalized by administrator: skipping 10s audit timer for $targetUrl")
            return
        }

        val tabId = tab.id
        val runnable = Runnable {
            val currentTab = getActiveTab()
            if (!shuttingDown && currentTab != null && currentTab.id == tabId && currentTab.url == targetUrl && currentTab.lastAuditedUrl != targetUrl) {
                if (remoteViewingClient?.isUrlLegalized(targetUrl) == true) {
                    Log.i(TAG, "Destination is legalized by administrator: skipping snapshot for $targetUrl")
                    return@Runnable
                }
                currentTab.lastAuditedUrl = targetUrl
                Log.d(TAG, "Capturing single 10-second audit snapshot for: $targetUrl ($targetTitle)")
                pixelCopyCapturer?.captureSingleSnapshot { jpegBytes ->
                    remoteViewingClient?.uploadAuditSnapshot(targetUrl, currentTab.title, jpegBytes)
                }
            }
        }
        auditSnapshotRunnable = runnable
        handler.postDelayed(runnable, 10_000L)
    }

    private fun saveLockedTabsState() {
        if (!::lockedTabsPrefs.isInitialized) {
            lockedTabsPrefs = getSharedPreferences("LockedTabsPrefs", Context.MODE_PRIVATE)
        }
        val editor = lockedTabsPrefs.edit()
        editor.putBoolean("all_tabs_locked", isAllTabsLocked)
        val lockedTabsArray = org.json.JSONArray()
        for (tab in tabs) {
            if (tab.isLocked || isAllTabsLocked) {
                val obj = org.json.JSONObject()
                val currentUrl = tab.url
                obj.put("url", currentUrl)
                obj.put("title", tab.title)
                obj.put("isLocked", true)
                lockedTabsArray.put(obj)
            }
        }
        editor.putString("locked_tabs_data", lockedTabsArray.toString())
        editor.apply()
    }

    private fun restoreLockedTabsState(): Boolean {
        if (!::lockedTabsPrefs.isInitialized) {
            lockedTabsPrefs = getSharedPreferences("LockedTabsPrefs", Context.MODE_PRIVATE)
        }
        val allLocked = lockedTabsPrefs.getBoolean("all_tabs_locked", false)
        val dataStr = lockedTabsPrefs.getString("locked_tabs_data", null)
        if (dataStr.isNullOrBlank()) {
            isAllTabsLocked = false
            return false
        }
        try {
            val jsonArray = org.json.JSONArray(dataStr)
            if (jsonArray.length() == 0) {
                isAllTabsLocked = false
                return false
            }
            isAllTabsLocked = allLocked
            // Close any existing default tabs
            val existingTabs = ArrayList(tabs)
            for (t in existingTabs) {
                t.session?.close()
            }
            tabs.clear()
            tabLayout.removeAllViews()
            activeTabId = -1

            for (i in 0 until jsonArray.length()) {
                val obj = jsonArray.getJSONObject(i)
                val url = obj.optString("url", streamConfig.getNoticeBoardUrl())
                val title = obj.optString("title", "Locked Tab")
                createNewTab(url, force = true, markLocked = true, initialTitle = title)
            }
            if (tabs.isNotEmpty()) {
                switchToTab(tabs[0].id)
            }
            syncTabLockStateToRemote()
            return true
        } catch (e: Exception) {
            Log.e(TAG, "Failed to restore locked tabs", e)
            return false
        }
    }

    private fun syncTabLockStateToRemote() {
        val activeTab = getActiveTab()
        val lockedCount = tabs.count { it.isLocked || isAllTabsLocked }
        remoteViewingClient?.setTabLockState(
            isCurrentLocked = activeTab?.isLocked == true || isAllTabsLocked,
            isAllLocked = isAllTabsLocked,
            lockedCount = lockedCount
        )
    }

    private fun lockActiveTab() {
        val currentTab = getActiveTab() ?: return
        currentTab.isLocked = true
        saveLockedTabsState()
        updateTabUI()
        syncTabLockStateToRemote()
        Toast.makeText(this, "🔒 Tab locked by administrator", Toast.LENGTH_SHORT).show()
    }

    private fun unlockActiveTab() {
        val currentTab = getActiveTab() ?: return
        currentTab.isLocked = false
        if (isAllTabsLocked) {
            isAllTabsLocked = false
        }
        saveLockedTabsState()
        updateTabUI()
        syncTabLockStateToRemote()
        Toast.makeText(this, "🔓 Tab unlocked by administrator", Toast.LENGTH_SHORT).show()
    }

    private fun lockAllTabs() {
        isAllTabsLocked = true
        for (tab in tabs) {
            tab.isLocked = true
        }
        saveLockedTabsState()
        updateTabUI()
        syncTabLockStateToRemote()
        Toast.makeText(this, "🔒 All tabs locked by administrator", Toast.LENGTH_SHORT).show()
    }

    private fun unlockAllTabs() {
        isAllTabsLocked = false
        for (tab in tabs) {
            tab.isLocked = false
        }
        saveLockedTabsState()
        updateTabUI()
        syncTabLockStateToRemote()
        Toast.makeText(this, "🔓 All tabs unlocked by administrator", Toast.LENGTH_SHORT).show()
    }

    private fun setupLoginOverlay() {
        if (loginOverlay != null) return
        loginOverlay = FrameLayout(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#E60B0F17"))
            isClickable = true
            isFocusable = true
            elevation = dp(90).toFloat()
            visibility = View.GONE

            val scrollContainer = android.widget.ScrollView(this@MainActivity).apply {
                layoutParams = FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
                )
                isFillViewport = true
            }

            val centerBox = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                setPadding(dp(20), dp(20), dp(20), dp(20))
            }

            val card = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER_HORIZONTAL
                val shape = GradientDrawable().apply {
                    cornerRadius = dp(20).toFloat()
                    setColor(Color.parseColor("#121826"))
                    setStroke(dp(1), Color.parseColor("#1F293D"))
                }
                background = shape
                setPadding(dp(28), dp(32), dp(28), dp(32))
                layoutParams = LinearLayout.LayoutParams(
                    dp(400).coerceAtMost((resources.displayMetrics.widthPixels * 0.92f).toInt()),
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
                elevation = dp(16).toFloat()
            }

            val iconView = TextView(this@MainActivity).apply {
                text = "🛡️"
                textSize = 34f
                gravity = Gravity.CENTER
                setPadding(0, 0, 0, dp(10))
            }
            card.addView(iconView)

            val titleView = TextView(this@MainActivity).apply {
                text = "DHIC Reading Hub"
                textSize = 21f
                setTextColor(Color.WHITE)
                typeface = android.graphics.Typeface.DEFAULT_BOLD
                gravity = Gravity.CENTER
                setPadding(0, 0, 0, dp(4))
            }
            card.addView(titleView)

            val subtitleView = TextView(this@MainActivity).apply {
                text = "Student Workstation Sign In"
                textSize = 13f
                setTextColor(Color.parseColor("#94A3B8"))
                gravity = Gravity.CENTER
                setPadding(0, 0, 0, dp(16))
            }
            card.addView(subtitleView)

            val banner = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                val bShape = GradientDrawable().apply {
                    cornerRadius = dp(10).toFloat()
                    setColor(Color.parseColor("#152033"))
                    setStroke(dp(1), Color.parseColor("#1E3A5F"))
                }
                background = bShape
                setPadding(dp(14), dp(10), dp(14), dp(10))
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { setMargins(0, 0, 0, dp(20)) }
            }
            val bannerText = TextView(this@MainActivity).apply {
                text = "🔒 Active session monitoring enabled. Unreturned or damaged equipment incurs rental fees and policy sanctions."
                textSize = 11.5f
                setTextColor(Color.parseColor("#93C5FD"))
                setLineSpacing(0f, 1.2f)
            }
            banner.addView(bannerText)
            card.addView(banner)

            val userLabel = TextView(this@MainActivity).apply {
                text = "STUDENT ID / USERNAME"
                textSize = 11f
                setTextColor(Color.parseColor("#94A3B8"))
                typeface = android.graphics.Typeface.DEFAULT_BOLD
                layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                    setMargins(0, 0, 0, dp(6))
                }
            }
            card.addView(userLabel)

            val usernameEdit = EditText(this@MainActivity).apply {
                tag = "username_edit"
                hint = "Enter username or ID"
                setHintTextColor(Color.parseColor("#475569"))
                setTextColor(Color.WHITE)
                textSize = 14f
                val editBg = GradientDrawable().apply {
                    cornerRadius = dp(10).toFloat()
                    setColor(Color.parseColor("#171F30"))
                    setStroke(dp(1), Color.parseColor("#27354E"))
                }
                background = editBg
                setPadding(dp(14), dp(12), dp(14), dp(12))
                isSingleLine = true
                layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                    setMargins(0, 0, 0, dp(14))
                }
            }
            card.addView(usernameEdit)

            val passLabel = TextView(this@MainActivity).apply {
                text = "PASSWORD"
                textSize = 11f
                setTextColor(Color.parseColor("#94A3B8"))
                typeface = android.graphics.Typeface.DEFAULT_BOLD
                layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                    setMargins(0, 0, 0, dp(6))
                }
            }
            card.addView(passLabel)

            val passwordEdit = EditText(this@MainActivity).apply {
                tag = "password_edit"
                hint = "Enter password"
                setHintTextColor(Color.parseColor("#475569"))
                setTextColor(Color.WHITE)
                textSize = 14f
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
                val editBg = GradientDrawable().apply {
                    cornerRadius = dp(10).toFloat()
                    setColor(Color.parseColor("#171F30"))
                    setStroke(dp(1), Color.parseColor("#27354E"))
                }
                background = editBg
                setPadding(dp(14), dp(12), dp(14), dp(12))
                isSingleLine = true
                layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                    setMargins(0, 0, 0, dp(14))
                }
            }
            card.addView(passwordEdit)

            val errorText = TextView(this@MainActivity).apply {
                tag = "login_error_text"
                visibility = View.GONE
                setTextColor(Color.parseColor("#FCA5A5"))
                textSize = 12f
                val errBg = GradientDrawable().apply {
                    cornerRadius = dp(8).toFloat()
                    setColor(Color.parseColor("#3B1818"))
                    setStroke(dp(1), Color.parseColor("#EF4444"))
                }
                background = errBg
                setPadding(dp(12), dp(10), dp(12), dp(10))
                layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                    setMargins(0, 0, 0, dp(14))
                }
            }
            card.addView(errorText)

            val loginBtn = Button(this@MainActivity).apply {
                text = "Sign In"
                textSize = 15f
                setTextColor(Color.WHITE)
                typeface = android.graphics.Typeface.DEFAULT_BOLD
                val btnBg = GradientDrawable().apply {
                    cornerRadius = dp(10).toFloat()
                    setColor(Color.parseColor("#2563EB"))
                }
                background = btnBg
                layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(48))
            }
            card.addView(loginBtn)

            loginBtn.setOnClickListener {
                val u = usernameEdit.text.toString().trim()
                val p = passwordEdit.text.toString().trim()
                if (u.isBlank() || p.isBlank()) {
                    errorText.text = "Please enter both roll number and password."
                    errorText.visibility = View.VISIBLE
                    return@setOnClickListener
                }

                loginBtn.isEnabled = false
                loginBtn.text = "Signing in..."
                errorText.visibility = View.GONE

                val client = remoteViewingClient
                if (client != null) {
                    client.login(u, p) { result ->
                        result.onSuccess { user ->
                            loginBtn.isEnabled = true
                            loginBtn.text = "Sign In"
                            onLoginSuccess(user)
                        }.onFailure { err ->
                            loginBtn.isEnabled = true
                            loginBtn.text = "Sign In"
                            errorText.text = err.message ?: "Authentication failed. Check network or credentials."
                            errorText.visibility = View.VISIBLE
                        }
                    }
                } else {
                    loginBtn.isEnabled = true
                    loginBtn.text = "Sign In"
                    errorText.text = "Connection client is initializing, please retry."
                    errorText.visibility = View.VISIBLE
                }
            }

            centerBox.addView(card)
            scrollContainer.addView(centerBox)
            addView(scrollContainer)
        }

        (window.decorView as? ViewGroup)?.addView(loginOverlay)
    }

    private fun showLoginOverlay(errorMessage: String? = null) {
        setupLoginOverlay()
        isLoginOverlayVisible = true
        loginOverlay?.visibility = View.VISIBLE
        loginOverlay?.findViewWithTag<EditText>("username_edit")?.setText("")
        loginOverlay?.findViewWithTag<EditText>("password_edit")?.setText("")
        val errorText = loginOverlay?.findViewWithTag<TextView>("login_error_text")
        if (!errorMessage.isNullOrBlank()) {
            errorText?.text = errorMessage
            errorText?.visibility = View.VISIBLE
        } else {
            errorText?.visibility = View.GONE
        }
    }

    private fun hideLoginOverlay() {
        isLoginOverlayVisible = false
        loginOverlay?.visibility = View.GONE
    }

    private fun onLoginSuccess(user: StudentUser) {
        hideLoginOverlay()
        updateStudentChip()
        val noticeBoardUrl = streamConfig.getNoticeBoardUrl()
        if (tabs.isEmpty()) {
            createNewTab(noticeBoardUrl)
        } else {
            loadUrlInActiveTab(noticeBoardUrl)
        }
        val classInfo = if (user.studentClass.isNotBlank()) " • Class ${user.studentClass}" else ""
        Toast.makeText(this, "Logged in as ${user.fullName} (${user.rollNo}$classInfo)", Toast.LENGTH_SHORT).show()
    }

    private fun updateStudentChip() {
        val user = remoteViewingClient?.currentUser
        if (user != null) {
            studentBadgeView?.visibility = View.VISIBLE
            val classInfo = if (user.studentClass.isNotBlank()) " • Class ${user.studentClass}" else ""
            studentNameText?.text = "👤 ${user.fullName} (${user.rollNo}$classInfo)"
        } else {
            studentBadgeView?.visibility = View.GONE
        }
    }

    private fun confirmStudentLogout() {
        val user = remoteViewingClient?.currentUser
        val name = user?.fullName ?: "Current Student"
        android.app.AlertDialog.Builder(this)
            .setTitle("Sign Out?")
            .setMessage("Session for $name will be closed. Cache and history will be cleared for the next student.")
            .setPositiveButton("Sign Out") { _, _ -> performStudentLogout() }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun performStudentLogout() {
        if (shuttingDown) return
        auditSnapshotRunnable?.let { handler.removeCallbacks(it) }
        auditSnapshotRunnable = null
        preWarmRunnable?.let { handler.removeCallbacks(it) }
        preWarmRunnable = null

        remoteViewingClient?.logout {
            // Server notified
        }

        mainGeckoView.releaseSession()
        tabs.forEach { tab ->
            tab.session?.let { mediaControls.remove(it) }
            tab.session?.close()
        }
        tabs.clear()
        preWarmedSession?.close()
        preWarmedSession = null
        mediaControls.clear()
        activeTabId = -1
        updateTabUI()
        updateStudentChip()
        SessionHistoryManager.clear()

        val progress = if (!isFinishing && !isDestroyed) {
            android.app.AlertDialog.Builder(this)
                .setTitle("Signing Out")
                .setMessage("Clearing browser sessions and cookies…")
                .setCancelable(false)
                .create()
                .also { it.show() }
        } else null

        val finishLogoutUi = {
            if (!isFinishing && !isDestroyed) {
                try { progress?.dismiss() } catch (_: Exception) {}
                showLoginOverlay()
                preWarmSession()
            }
        }

        val app = application as SafeBrowserApp
        try {
            app.clearAllWebDataForLogout().accept({
                Thread {
                    try {
                        getSharedPreferences("SafeBrowserPrefs", MODE_PRIVATE).edit().clear().commit()
                        for (root in listOfNotNull(cacheDir, codeCacheDir, externalCacheDir)) {
                            LogoutCacheCleaner.clear(root)
                        }
                    } catch (e: Exception) {
                        Log.w(TAG, "Cache clear on student logout warning", e)
                    }
                    runOnUiThread { finishLogoutUi() }
                }.start()
            }, { err ->
                Log.w(TAG, "Gecko storage clear warning on student logout", err)
                app.clearBrowsingData()
                try { LogoutCacheCleaner.clear(cacheDir) } catch (_: Exception) {}
                runOnUiThread { finishLogoutUi() }
            })
        } catch (e: Exception) {
            Log.w(TAG, "Failed clearing Gecko storage on student logout", e)
            app.clearBrowsingData()
            try { LogoutCacheCleaner.clear(cacheDir) } catch (_: Exception) {}
            finishLogoutUi()
        }
    }
}
