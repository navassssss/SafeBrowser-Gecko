package com.yourcompany.safebrowser.remoteview

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.os.BatteryManager
import android.os.Build
import android.provider.Settings
import java.net.NetworkInterface
import java.util.Collections
import java.util.UUID

class DeviceIdentityManager(private val context: Context) {

    private val prefs: SharedPreferences =
        context.getSharedPreferences("RemoteViewSettings", Context.MODE_PRIVATE)

    companion object {
        private const val KEY_DEVICE_ID = "remote_device_id"
        private const val KEY_TABLET_NAME = "remote_tablet_name"
    }

    val deviceId: String = initDeviceId()
    var tabletName: String = initTabletName()
        private set

    val deviceModel: String = "${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL}"
    val osVersion: String = "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})"

    private fun initDeviceId(): String {
        val existing = prefs.getString(KEY_DEVICE_ID, null)
        if (!existing.isNullOrBlank()) return existing

        val androidId = runCatching {
            Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID)
        }.getOrNull()

        val id = if (!androidId.isNullOrBlank() && androidId != "9774d56d682e549c") {
            "tablet-${androidId.takeLast(6).lowercase()}"
        } else {
            "tablet-${UUID.randomUUID().toString().replace("-", "").take(6)}"
        }

        prefs.edit().putString(KEY_DEVICE_ID, id).apply()
        return id
    }

    private fun initTabletName(): String {
        val existing = prefs.getString(KEY_TABLET_NAME, null)
        if (!existing.isNullOrBlank()) return existing

        val defaultName = "Tablet ${deviceId.takeLast(4).uppercase()}"
        prefs.edit().putString(KEY_TABLET_NAME, defaultName).apply()
        return defaultName
    }

    fun updateTabletName(newName: String) {
        val trimmed = newName.trim()
        if (trimmed.isNotEmpty()) {
            tabletName = trimmed
            prefs.edit().putString(KEY_TABLET_NAME, trimmed).apply()
        }
    }

    fun getBatteryPercent(): Int {
        return try {
            val batteryStatus: Intent? = IntentFilter(Intent.ACTION_BATTERY_CHANGED).let { filter ->
                context.registerReceiver(null, filter)
            }
            val level = batteryStatus?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
            val scale = batteryStatus?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
            if (level >= 0 && scale > 0) {
                ((level.toFloat() / scale.toFloat()) * 100).toInt()
            } else -1
        } catch (e: Exception) {
            -1
        }
    }

    fun isBatteryCharging(): Boolean {
        return try {
            val batteryStatus: Intent? = IntentFilter(Intent.ACTION_BATTERY_CHANGED).let { filter ->
                context.registerReceiver(null, filter)
            }
            val status = batteryStatus?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
            status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        } catch (e: Exception) {
            false
        }
    }

    fun getLocalIpAddress(): String {
        try {
            val interfaces = Collections.list(NetworkInterface.getNetworkInterfaces())
            for (intf in interfaces) {
                if (intf.isLoopback || !intf.isUp) continue
                val addrs = Collections.list(intf.inetAddresses)
                for (addr in addrs) {
                    if (!addr.isLoopbackAddress) {
                        val sAddr = addr.hostAddress ?: continue
                        val isIPv4 = sAddr.indexOf(':') < 0
                        if (isIPv4) return sAddr
                    }
                }
            }
        } catch (ignored: Exception) {}
        return "127.0.0.1"
    }
}
