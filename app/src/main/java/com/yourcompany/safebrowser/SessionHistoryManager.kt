package com.yourcompany.safebrowser

import android.net.Uri

object SessionHistoryManager {
    data class HistoryEntry(val url: String, var title: String, var timestamp: Long)
    
    private val history = mutableListOf<HistoryEntry>()

    private val ignoredTitles = setOf(
        "Just a moment...",
        "New Tab",
        "about:blank",
        "Connecting...",
        "Loading..."
    )

    private val ignoredSchemes = setOf(
        "data",
        "about",
        "safebrowser",
        "chrome",
        "resource"
    )

    fun add(url: String, title: String) {
        if (url.isBlank()) return
        
        val uri = try { Uri.parse(url) } catch (e: Exception) { null }
        if (uri != null && ignoredSchemes.contains(uri.scheme)) return
        
        // Filter out implementation details or launcher pages
        if (url.contains("launcher.html") || url.contains("base64,")) return
        
        val cleanTitle = title.trim()
        if (cleanTitle.isBlank() || ignoredTitles.contains(cleanTitle)) return

        synchronized(history) {
            // If the same URL is added again, just update its title and timestamp to prevent duplicates
            val host = uri?.host
            val existing = history.find { 
                it.url == url || (it.title == cleanTitle && host != null && try { Uri.parse(it.url).host } catch (e: Exception) { null } == host) 
            }
            if (existing != null) {
                existing.title = cleanTitle
                existing.timestamp = System.currentTimeMillis()
                // Move it to the end (most recent)
                history.remove(existing)
                history.add(existing)
            } else {
                history.add(HistoryEntry(url, cleanTitle, System.currentTimeMillis()))
            }
        }
    }

    fun getAll(): List<HistoryEntry> = synchronized(history) {
        history.toList().reversed()
    }

    fun clear() = synchronized(history) {
        history.clear()
    }
}
