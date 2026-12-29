/* Shared policy rules used by the background, document guards and tests. */
const SafeRules = (() => {
    const defaults = {
        videoBlocking: true, audioBlocking: true, gamesBlocking: true, fullMute: true,
        blockedDomains: [], blockedKeywords: [], whitelistedDomains: [],
        gameDomains: ["gamedistribution.com", "gamepix.com", "poki.com", "poki-gdn.com", "crazygames.com", "crazygamescdn.com", "itch.io"],
        gameUrlPrefixes: [],
        videoExtensions: [".mp4", ".webm", ".m3u8", ".ts", ".mkv", ".avi", ".mov", ".flv", ".wmv", ".3gp", ".mpd", ".m4v", ".f4v", ".m4s"],
        audioExtensions: [".mp3", ".wav", ".ogg", ".flac", ".m4a", ".aac", ".wma", ".mka", ".opus"]
    };
    function normalize(input) {
        if (!input || typeof input !== "object") throw new Error("Missing policy");
        const result = {};
        for (const [key, fallback] of Object.entries(defaults)) {
            const value = input[key] === undefined ? fallback : input[key];
            if (typeof fallback === "boolean") {
                if (typeof value !== "boolean") throw new Error("Invalid " + key);
                result[key] = value;
            } else {
                if (!Array.isArray(value) || !value.every(v => typeof v === "string")) throw new Error("Invalid " + key);
                result[key] = value.map(v => v.trim().toLowerCase()).filter(Boolean);
            }
        }
        return result;
    }
    const hostMatches = (host, domains) => domains.some(d => host === d || host.endsWith("." + d));
    function extensionType(path, p) {
        const ext = path.toLowerCase().match(/\.[a-z0-9]+$/)?.[0];
        if (p.videoBlocking && p.videoExtensions.includes(ext)) return "Video";
        if (p.audioBlocking && p.audioExtensions.includes(ext)) return "Audio";
        return null;
    }
    // Treat Google's standalone funbox/interactive-Doodle namespaces as restricted.
    // Keep utility widgets available; search query text is never a game signal.
    const googleTools = new Set(["calculator", "color_picker", "colorpicker", "metronome", "tuner", "timer", "stopwatch", "breathing", "meditate", "spinner", "coin_flip", "flip_a_coin", "roll_dice", "roll_a_die"]);
    function googleGameUrl(url) {
        try {
            const u = new URL(url);
            const googleHost = /^(?:www\.)?google\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(u.hostname);
            if (hostMatches(u.hostname, ["gamesnacks.com", "snake.googlemaps.com", "santatracker.google.com"])) return true;
            if (googleHost && /^\/fbx\/?$/.test(u.pathname)) {
                const widgets = u.searchParams.getAll("fbx");
                return widgets.some(id => id && !googleTools.has(id.toLowerCase()));
            }
            const assetsHost = googleHost || u.hostname === "www.gstatic.com";
            if (!assetsHost) return false;
            const widget = u.pathname.match(/^\/logos\/fnbx\/([^/]+)/);
            if (widget) return !googleTools.has(widget[1].toLowerCase());
            // Block interactive Doodle documents/code, not ordinary logo images.
            return /^\/logos\/(?:\d{4}|doodles)\/.+\.(?:html?|js|mjs|wasm)$/i.test(u.pathname) ||
                /^\/logos\/\d{4}\/(?:[^/.]+\/)*$/.test(u.pathname);
        } catch (_) { return false; }
    }
    function gameUrl(url, p) {
        try {
            const u = new URL(url);
            return googleGameUrl(url) || hostMatches(u.hostname, p.gameDomains) || p.gameUrlPrefixes.some(prefix => {
                const rule = new URL(prefix);
                return u.origin === rule.origin && (u.pathname === rule.pathname || u.pathname.startsWith(rule.pathname.replace(/\/$/, "") + "/"));
            });
        } catch (_) { return false; }
    }
    function requestReason(details, p) {
        let u;
        try { u = new URL(details.url); } catch (_) { return null; }
        if (p.gamesBlocking && details.type !== "main_frame" &&
            (googleGameUrl(u.href) || (details.type === "script" &&
                googleGameUrl(details.documentUrl || details.originUrl)))) return "Game";
        if (p.gamesBlocking && details.type === "sub_frame" && gameUrl(u.href, p)) return "Game";
        if (p.gamesBlocking && details.type === "script" &&
            (/\/phaser(?:[.-][\w.-]+)?\.js$/i.test(u.pathname) || /\/UnityLoader\.js$/i.test(u.pathname) || /\/Build\/[^/]+\.loader\.js$/.test(u.pathname))) return "Game";
        const media = extensionType(u.pathname, p);
        if (media) return media;
        if (details.type === "media" && p.videoBlocking && p.audioBlocking) return "Media";
        if (!hostMatches(u.hostname, p.whitelistedDomains)) {
            if (hostMatches(u.hostname.replace(/^www\./, ""), p.blockedDomains)) return "Domain";
            // Keywords describe navigations, not opaque API payloads or asset hashes.
            if (["main_frame", "sub_frame"].includes(details.type) &&
                p.blockedKeywords.some(k => (u.hostname + u.pathname).toLowerCase().includes(k))) return "Keyword";
        }
        return null;
    }
    function responseReason(headers, p) {
        const get = name => (headers.find(h => h.name.toLowerCase() === name)?.value || "").toLowerCase();
        const mime = get("content-type").split(";")[0].trim();
        if (p.audioBlocking && mime.startsWith("audio/")) return "Audio";
        if (p.videoBlocking && mime.startsWith("video/")) return "Video";
        if ((p.audioBlocking || p.videoBlocking) && ["application/vnd.apple.mpegurl", "application/x-mpegurl", "application/dash+xml", "application/ogg"].includes(mime)) return "Media";
        const filename = get("content-disposition").match(/filename\*?\s*=\s*(?:utf-8''|["'])?([^"';]+)/)?.[1];
        if (filename) {
            try { return extensionType(decodeURIComponent(filename).trim(), p); } catch (_) { return extensionType(filename.trim(), p); }
        }
        return null;
    }
    return { defaults, normalize, hostMatches, extensionType, googleGameUrl, gameUrl, requestReason, responseReason };
})();
if (typeof module !== "undefined") module.exports = SafeRules;
