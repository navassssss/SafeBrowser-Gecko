package com.yourcompany.safebrowser

import java.io.File

/** Deletes contents of an explicitly selected app cache, never its root or linked external data. */
internal object LogoutCacheCleaner {
    fun clear(root: File) {
        val canonicalRoot = root.canonicalFile
        fun remove(entry: File) {
            check(entry.canonicalPath.startsWith(canonicalRoot.path + File.separator)) { "Cache path escaped its root" }
            if (entry.isDirectory) (entry.listFiles() ?: error("Could not read cache directory")).forEach { remove(it) }
            check(!entry.exists() || entry.delete()) { "Could not clear cache entry" }
        }
        if (root.exists()) (root.listFiles() ?: error("Could not read cache directory")).forEach { remove(it) }
    }
}
