package com.yourcompany.safebrowser.remoteview

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Rect
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.util.Log
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import java.io.ByteArrayOutputStream
import java.util.concurrent.atomic.AtomicBoolean

class PixelCopyScreenCapturer(
    private val activity: Activity,
    private val config: StreamConfig,
    private val listener: FrameListener
) {
    fun interface FrameListener {
        fun onFrameCaptured(jpegBytes: ByteArray, width: Int, height: Int, timestamp: Long)
    }

    companion object {
        private const val TAG = "PixelCopyCapturer"
    }

    private var handlerThread: HandlerThread? = null
    private var captureHandler: Handler? = null

    private val isRunning = AtomicBoolean(false)
    private val isPaused = AtomicBoolean(false)
    private val isCapturing = AtomicBoolean(false)

    // Double buffering to eliminate GC thrashing
    private var bufferA: Bitmap? = null
    private var bufferB: Bitmap? = null
    private var surfaceBuffer: Bitmap? = null
    private var currentBuffer = 0

    private var cachedWidth = 0
    private var cachedHeight = 0
    private val outputStream = ByteArrayOutputStream(64 * 1024)

    private val captureRunnable = Runnable { captureNextFrame() }

    @Synchronized
    fun start(startPaused: Boolean = false) {
        if (isRunning.getAndSet(true)) {
            if (!startPaused) resume()
            return
        }

        isPaused.set(startPaused)
        val thread = HandlerThread("PixelCopyCapturerThread").apply { start() }
        handlerThread = thread
        captureHandler = Handler(thread.looper)

        Log.i(TAG, "Screen capturer started (startPaused=$startPaused)")
        if (!startPaused) {
            captureHandler?.post { captureNextFrame() }
        }
    }

    @Synchronized
    fun pause() {
        isPaused.set(true)
        captureHandler?.removeCallbacks(captureRunnable)
        Log.i(TAG, "Screen capturer paused")
    }

    @Synchronized
    fun resume() {
        if (!isRunning.get()) {
            start(startPaused = false)
            return
        }
        val wasPaused = isPaused.getAndSet(false)
        Log.i(TAG, "Screen capturer resumed (wasPaused=$wasPaused)")
        captureHandler?.removeCallbacks(captureRunnable)
        captureHandler?.post { captureNextFrame() }
    }

    @Synchronized
    fun setTargetFps(fps: Int) {
        if (fps <= 0) {
            pause()
        } else {
            config.targetFps = fps.coerceIn(1, 30)
            if (isPaused.get()) {
                resume()
            }
        }
    }

    @Synchronized
    fun stop() {
        if (!isRunning.getAndSet(false)) return
        isPaused.set(false)

        captureHandler?.removeCallbacks(captureRunnable)
        handlerThread?.quitSafely()
        handlerThread = null
        captureHandler = null

        recycleBitmaps()
        Log.i(TAG, "Screen capturer stopped")
    }

    /**
     * Captures a high-quality audit snapshot on demand (e.g. after 10s of page visit).
     */
    fun captureSingleSnapshot(callback: (ByteArray) -> Unit) {
        val handler = captureHandler ?: run {
            if (!isRunning.get()) start()
            captureHandler
        } ?: return

        handler.post {
            if (activity.isFinishing || activity.isDestroyed) return@post
            val window = activity.window ?: return@post
            val decorView = window.peekDecorView() ?: return@post
            val w = decorView.width
            val h = decorView.height
            if (w <= 0 || h <= 0) return@post

            val scale = config.targetWidth.toFloat() / w.coerceAtLeast(1)
            val targetW = config.targetWidth
            val targetH = (h * scale).toInt().coerceAtLeast(1)

            try {
                val snapshotBitmap = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888)
                PixelCopy.request(window, snapshotBitmap, { result ->
                    if (result == PixelCopy.SUCCESS) {
                        val surfaceView = if (!config.useTextureView) findSurfaceView(decorView) else null
                        if (surfaceView != null && surfaceView.holder.surface.isValid && surfaceView.width > 0 && surfaceView.height > 0) {
                            val svLoc = IntArray(2)
                            surfaceView.getLocationInWindow(svLoc)
                            val svW = (surfaceView.width * scale).toInt().coerceAtLeast(1)
                            val svH = (surfaceView.height * scale).toInt().coerceAtLeast(1)
                            val svBmp = Bitmap.createBitmap(svW, svH, Bitmap.Config.ARGB_8888)
                            PixelCopy.request(surfaceView, svBmp, { svRes ->
                                if (svRes == PixelCopy.SUCCESS) {
                                    val canvas = Canvas(snapshotBitmap)
                                    canvas.drawBitmap(svBmp, svLoc[0] * scale, svLoc[1] * scale, null)
                                }
                                svBmp.recycle()
                                compressAndDeliverSnapshot(snapshotBitmap, callback)
                            }, handler)
                        } else {
                            compressAndDeliverSnapshot(snapshotBitmap, callback)
                        }
                    } else {
                        snapshotBitmap.recycle()
                    }
                }, handler)
            } catch (e: Exception) {
                Log.e(TAG, "Failed taking audit snapshot", e)
            }
        }
    }

    private fun compressAndDeliverSnapshot(bitmap: Bitmap, callback: (ByteArray) -> Unit) {
        try {
            val stream = ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.JPEG, 75, stream)
            val data = stream.toByteArray()
            Handler(activity.mainLooper).post { callback(data) }
        } catch (e: Exception) {
            Log.e(TAG, "Failed compressing audit snapshot", e)
        } finally {
            bitmap.recycle()
        }
    }

    private fun recycleBitmaps() {
        bufferA?.recycle()
        bufferA = null
        bufferB?.recycle()
        bufferB = null
        surfaceBuffer?.recycle()
        surfaceBuffer = null
        cachedWidth = 0
        cachedHeight = 0
    }

    private fun scheduleNext(delayMs: Long) {
        if (!isRunning.get() || isPaused.get()) return
        val interval = (1000L / config.targetFps.coerceIn(1, 30)).coerceAtLeast(16L)
        val actualDelay = (interval - delayMs).coerceAtLeast(0L)
        captureHandler?.postDelayed(captureRunnable, actualDelay)
    }

    private fun captureNextFrame() {
        if (!isRunning.get() || isPaused.get()) return

        if (activity.isFinishing || activity.isDestroyed) {
            stop()
            return
        }

        val window = activity.window ?: run {
            scheduleNext(0)
            return
        }

        val decorView = window.peekDecorView() ?: run {
            // View hierarchy not ready yet; retry soon
            scheduleNext(0)
            return
        }

        val decorWidth = decorView.width
        val decorHeight = decorView.height
        if (decorWidth <= 0 || decorHeight <= 0) {
            scheduleNext(0)
            return
        }

        // Calculate scaled dimensions
        val scale = config.targetWidth.toFloat() / decorWidth.coerceAtLeast(1)
        val targetW = config.targetWidth
        val targetH = (decorHeight * scale).toInt().coerceAtLeast(1)

        // Ensure buffers match current dimension
        if (targetW != cachedWidth || targetH != cachedHeight || bufferA == null || bufferB == null) {
            recycleBitmaps()
            try {
                bufferA = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888)
                bufferB = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888)
                cachedWidth = targetW
                cachedHeight = targetH
            } catch (e: OutOfMemoryError) {
                Log.e(TAG, "OOM allocating double-buffered bitmaps for PixelCopy", e)
                scheduleNext(0)
                return
            }
        }

        val targetBitmap = if (currentBuffer == 0) bufferA!! else bufferB!!
        currentBuffer = 1 - currentBuffer

        if (isCapturing.getAndSet(true)) {
            // Previous frame still in flight; drop this frame (backpressure protection)
            scheduleNext(0)
            return
        }

        val startTime = SystemClock.uptimeMillis()

        try {
            // PixelCopy automatically scales window contents into targetBitmap
            PixelCopy.request(window, targetBitmap, { copyResult ->
                if (copyResult == PixelCopy.SUCCESS) {
                    val surfaceView = if (!config.useTextureView) findSurfaceView(decorView) else null
                    if (surfaceView != null && surfaceView.holder.surface.isValid && surfaceView.width > 0 && surfaceView.height > 0) {
                        tryCompositeSurfaceViewAndEmit(surfaceView, targetBitmap, scale, targetW, targetH, startTime)
                    } else {
                        emitCapturedFrame(targetBitmap, targetW, targetH, startTime)
                    }
                } else {
                    Log.w(TAG, "PixelCopy request finished with error code: $copyResult")
                    isCapturing.set(false)
                    scheduleNext(SystemClock.uptimeMillis() - startTime)
                }
            }, captureHandler ?: Handler(activity.mainLooper))
        } catch (e: Exception) {
            Log.e(TAG, "Failed invoking PixelCopy.request", e)
            isCapturing.set(false)
            scheduleNext(0)
        }
    }

    private fun tryCompositeSurfaceViewAndEmit(
        surfaceView: SurfaceView,
        baseBitmap: Bitmap,
        scale: Float,
        targetW: Int,
        targetH: Int,
        startTime: Long
    ) {
        val location = IntArray(2)
        surfaceView.getLocationInWindow(location)
        val svW = (surfaceView.width * scale).toInt().coerceAtLeast(1)
        val svH = (surfaceView.height * scale).toInt().coerceAtLeast(1)

        if (surfaceBuffer == null || surfaceBuffer?.width != svW || surfaceBuffer?.height != svH) {
            surfaceBuffer?.recycle()
            surfaceBuffer = Bitmap.createBitmap(svW, svH, Bitmap.Config.ARGB_8888)
        }

        val svBitmap = surfaceBuffer
        if (svBitmap == null) {
            emitCapturedFrame(baseBitmap, targetW, targetH, startTime)
            return
        }

        try {
            PixelCopy.request(surfaceView, svBitmap, { svResult ->
                if (svResult == PixelCopy.SUCCESS) {
                    val canvas = Canvas(baseBitmap)
                    val left = location[0] * scale
                    val top = location[1] * scale
                    canvas.drawBitmap(svBitmap, left, top, null)
                }
                emitCapturedFrame(baseBitmap, targetW, targetH, startTime)
            }, captureHandler ?: Handler(activity.mainLooper))
        } catch (e: Exception) {
            emitCapturedFrame(baseBitmap, targetW, targetH, startTime)
        }
    }

    private fun emitCapturedFrame(targetBitmap: Bitmap, targetW: Int, targetH: Int, startTime: Long) {
        val captureDuration = SystemClock.uptimeMillis() - startTime
        try {
            outputStream.reset()
            targetBitmap.compress(Bitmap.CompressFormat.JPEG, config.jpegQuality, outputStream)
            val jpegData = outputStream.toByteArray()

            listener.onFrameCaptured(
                jpegBytes = jpegData,
                width = targetW,
                height = targetH,
                timestamp = System.currentTimeMillis()
            )
        } catch (e: Exception) {
            Log.e(TAG, "Failed compressing or emitting captured frame", e)
        } finally {
            isCapturing.set(false)
            scheduleNext(captureDuration)
        }
    }

    private var cachedSurfaceViewRef: java.lang.ref.WeakReference<SurfaceView>? = null

    private fun findSurfaceView(root: View): SurfaceView? {
        val cached = cachedSurfaceViewRef?.get()
        if (cached != null && cached.isAttachedToWindow && cached.holder.surface.isValid) return cached
        val found = searchSurfaceView(root)
        if (found != null) {
            cachedSurfaceViewRef = java.lang.ref.WeakReference(found)
        }
        return found
    }

    private fun searchSurfaceView(root: View): SurfaceView? {
        if (root is SurfaceView) return root
        if (root is ViewGroup) {
            for (i in 0 until root.childCount) {
                val found = searchSurfaceView(root.getChildAt(i))
                if (found != null) return found
            }
        }
        return null
    }
}
