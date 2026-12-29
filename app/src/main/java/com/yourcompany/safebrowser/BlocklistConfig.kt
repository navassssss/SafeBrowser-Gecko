package com.yourcompany.safebrowser

import com.google.gson.annotations.SerializedName

data class BlocklistConfig(
    @SerializedName("version")
    val version: String? = null,
    @SerializedName("updated")
    val updated: String? = null,
    @SerializedName("blocked_domains")
    val blockedDomains: List<String>? = null,
    @SerializedName("blocked_keywords")
    val blockedKeywords: List<String>? = null,
    @SerializedName("video_blocking")
    val videoBlocking: Boolean? = true,
    @SerializedName("audio_blocking")
    val audioBlocking: Boolean? = true,
    @SerializedName("full_mute")
    val fullMute: Boolean? = true,
    @SerializedName("games_blocking")
    val gamesBlocking: Boolean? = true,
    @SerializedName("game_domains")
    val gameDomains: List<String>? = null,
    @SerializedName("game_url_prefixes")
    val gameUrlPrefixes: List<String>? = null,
    @SerializedName("dns_filter")
    val dnsFilter: String? = "family",
    @SerializedName("shortcuts")
    val shortcuts: List<Shortcut>? = null
)

data class Shortcut(
    @SerializedName("title") val title: String,
    @SerializedName("icon") val icon: String,
    @SerializedName("url") val url: String
)
