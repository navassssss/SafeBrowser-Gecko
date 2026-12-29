package com.yourcompany.safebrowser.remoteview

import android.content.Context
import android.util.Base64
import android.util.Log
import com.google.gson.Gson
import com.google.gson.JsonObject
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Manages an on-device offline queue for visual audit snapshots.
 * If the server is offline or network is temporarily lost, captured snapshots
 * are safely written to a sandboxed local disk queue and sequentially uploaded
 * as soon as server connectivity is restored.
 */
class OfflineAuditQueueManager(
    private val context: Context,
    private val config: StreamConfig,
    private val okHttpClient: OkHttpClient,
    private val gson: Gson
) {
    companion object {
        private const val TAG = "OfflineAuditQueue"
        private const val MAX_QUEUE_SIZE = 25
    }

    private val executor = Executors.newSingleThreadExecutor()
    private val isFlushing = AtomicBoolean(false)
    private val queueDir: File by lazy {
        File(context.cacheDir, "offline_audit_queue").apply {
            if (!exists()) mkdirs()
        }
    }

    data class QueuedAuditMeta(
        val id: String,
        val username: String,
        val deviceId: String,
        val url: String,
        val pageTitle: String,
        val timestamp: Long,
        val imageFileName: String
    )

    fun enqueue(
        username: String,
        deviceId: String,
        url: String,
        pageTitle: String,
        jpegBytes: ByteArray,
        timestamp: Long
    ) {
        executor.execute {
            try {
                if (!queueDir.exists()) queueDir.mkdirs()

                // Enforce max queue size to conserve storage
                val existingMeta = queueDir.listFiles { _, name -> name.endsWith(".meta") } ?: emptyArray()
                if (existingMeta.size >= MAX_QUEUE_SIZE) {
                    val oldest = existingMeta.minByOrNull { it.lastModified() }
                    oldest?.let { metaFile ->
                        val baseName = metaFile.nameWithoutExtension
                        File(queueDir, "$baseName.jpg").delete()
                        metaFile.delete()
                    }
                }

                val id = "snap_${timestamp}_${System.currentTimeMillis()}"
                val imgFile = File(queueDir, "$id.jpg")
                val metaFile = File(queueDir, "$id.meta")

                imgFile.writeBytes(jpegBytes)

                val meta = QueuedAuditMeta(
                    id = id,
                    username = username,
                    deviceId = deviceId,
                    url = url,
                    pageTitle = pageTitle,
                    timestamp = timestamp,
                    imageFileName = imgFile.name
                )
                metaFile.writeText(gson.toJson(meta))

                Log.i(TAG, "Queued offline audit snapshot for: $url (pending queue size=${getQueueSize()})")
            } catch (e: Exception) {
                Log.e(TAG, "Failed enqueuing offline audit snapshot", e)
            }
        }
    }

    fun getQueueSize(): Int {
        return queueDir.listFiles { _, name -> name.endsWith(".meta") }?.size ?: 0
    }

    fun flushQueue(onViolationAction: ((category: String, url: String, reason: String, fineAmount: String) -> Unit)? = null) {
        if (!isFlushing.compareAndSet(false, true)) return

        executor.execute {
            try {
                val metaFiles = queueDir.listFiles { _, name -> name.endsWith(".meta") }
                    ?.sortedBy { it.lastModified() } ?: emptyList()

                if (metaFiles.isEmpty()) {
                    isFlushing.set(false)
                    return@execute
                }

                Log.i(TAG, "Starting flush of ${metaFiles.size} offline audit snapshot(s)...")

                val httpUrl = "${config.getHttpBaseUrl()}/api/audit/snapshot"

                for (metaFile in metaFiles) {
                    try {
                        val metaJson = metaFile.readText()
                        val meta = gson.fromJson(metaJson, QueuedAuditMeta::class.java) ?: continue
                        val imgFile = File(queueDir, meta.imageFileName)

                        if (!imgFile.exists()) {
                            metaFile.delete()
                            continue
                        }

                        val jpegBytes = imgFile.readBytes()
                        val base64 = Base64.encodeToString(jpegBytes, Base64.NO_WRAP)

                        val payload = JsonObject().apply {
                            addProperty("username", meta.username)
                            addProperty("deviceId", meta.deviceId)
                            addProperty("url", meta.url)
                            addProperty("pageTitle", meta.pageTitle)
                            addProperty("imageBase64", base64)
                            addProperty("timestamp", meta.timestamp)
                            addProperty("offlineQueued", true)
                        }

                        val body = payload.toString().toRequestBody("application/json; charset=utf-8".toMediaTypeOrNull())
                        val request = Request.Builder().url(httpUrl).post(body).build()

                        val response = okHttpClient.newCall(request).execute()
                        if (response.isSuccessful) {
                            val respStr = response.body?.string().orEmpty()
                            try {
                                val respJson = gson.fromJson(respStr, JsonObject::class.java)
                                if (respJson?.get("action")?.asString == "close_tab") {
                                    val cat = respJson.get("category")?.asString ?: "GAMING"
                                    val rsn = respJson.get("reason")?.asString ?: "Prohibited game detected."
                                    val fine = respJson.get("fineAmount")?.asString ?: "₹750"
                                    onViolationAction?.invoke(cat, meta.url, rsn, fine)
                                }
                            } catch (_: Exception) {}

                            // Clean up successfully uploaded files
                            imgFile.delete()
                            metaFile.delete()
                            Log.d(TAG, "Uploaded queued offline snapshot for: ${meta.url}")
                            Thread.sleep(150) // Pace uploads gracefully
                        } else {
                            Log.w(TAG, "Queued upload returned status ${response.code}, pausing flush")
                            break
                        }
                    } catch (e: Exception) {
                        Log.w(TAG, "Server connection lost during flush, stopping: ${e.message}")
                        break
                    }
                }
            } finally {
                isFlushing.set(false)
            }
        }
    }
}
