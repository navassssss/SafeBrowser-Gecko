(() => {
    let policy = SafeRules.normalize(SafeRules.defaults);
    const page = window.wrappedJSObject;
    const observed = new WeakSet();
    const roots = new Set();
    const protectedElements = new WeakSet();
    const knownGameCanvas = element => element.localName === "canvas" && (SafeRules.googleGameUrl(location.href) || /^(?:unity-canvas|gamecanvas|game-canvas|c2canvas|c3canvas)$/i.test(element.id));
    const mediaBlocked = element => element.localName === "video" ? policy.videoBlocking : policy.audioBlocking;
    const soundMuted = () => policy.fullMute || policy.audioBlocking;
    const denied = () => new page.DOMException("Blocked by browser policy", "NotAllowedError");
    const work = DomWork.create(inspect, function* (root) {
        yield root;
        const walker = document.createTreeWalker(root, 1);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) yield node;
    }, callback => setTimeout(callback, 0));

    // Firefox's compartment bridge avoids inline-script CSP. Policy remains in the isolated world.
    function replace(object, name, fn) {
        if (!object || typeof object[name] !== "function") return;
        const desc = Object.getOwnPropertyDescriptor(object, name);
        if (desc && desc.configurable === false) return;
        Object.defineProperty(object, name, { value: exportFunction(fn, page), configurable: true, writable: true });
    }
    function install(name, operation) {
        try { operation(); } catch (error) { console.error("SafeBrowser guard failed: " + name, error); }
    }
    function stopMedia(element) {
        if (soundMuted()) {
            try { if (!element.muted) element.muted = true; } catch (_) {}
        }
        if (!mediaBlocked(element)) return;
        try {
            if (!element.paused) element.pause();
            if (!element.muted) element.muted = true;
            if (element.srcObject) element.srcObject = null;
            if (element.hasAttribute("src")) element.removeAttribute("src");
            for (const source of element.querySelectorAll("source[src]")) source.removeAttribute("src");
            if (!element.hidden) element.hidden = true;
            if (element.style.getPropertyValue("display") !== "none" || element.style.getPropertyPriority("display") !== "important") {
                element.style.setProperty("display", "none", "important");
            }
        } catch (_) {}
    }
    function suppressGame(element) {
        if (!policy.gamesBlocking) return;
        const embedded = ["iframe", "object", "embed"].includes(element.localName);
        const src = element.getAttribute("src") || element.getAttribute("data");
        const knownCanvas = knownGameCanvas(element);
        let knownEmbed = false;
        try { knownEmbed = embedded && src && SafeRules.gameUrl(new URL(src, document.baseURI).href, policy); } catch (_) {}
        if (!(knownCanvas || knownEmbed || protectedElements.has(element))) return;
        if (embedded) {
            if (element.hasAttribute("src")) element.removeAttribute("src");
            if (element.hasAttribute("data")) element.removeAttribute("data");
            if (element.hasAttribute("srcdoc")) element.removeAttribute("srcdoc");
        }
        if (!element.hidden) element.hidden = true;
        if (element.style.getPropertyValue("display") !== "none" || element.style.getPropertyPriority("display") !== "important") {
            element.style.setProperty("display", "none", "important");
        }
        if (!protectedElements.has(element)) {
            protectedElements.add(element);
            const notice = document.createElement("span");
            notice.textContent = "Game blocked by browser policy";
            element.insertAdjacentElement("afterend", notice);
        }
    }
    function inspect(root) {
        if (root.nodeType === Node.ELEMENT_NODE) {
            if (root.matches("audio,video")) stopMedia(root);
            if (root.localName === "source" && root.parentElement?.matches("audio,video")) stopMedia(root.parentElement);
            suppressGame(root);
            if (root.shadowRoot) observe(root.shadowRoot);
        }
    }
    function observe(root) {
        if (observed.has(root)) return;
        observed.add(root);
        roots.add(new WeakRef(root));
        new MutationObserver(mutations => {
            for (const mutation of mutations) {
                if (mutation.type === "attributes") {
                    if (mutation.target.matches("audio,video,source,iframe,object,embed,canvas")) work.enqueue(mutation.target);
                } else for (const node of mutation.addedNodes) {
                    if (node.nodeType === Node.ELEMENT_NODE) work.enqueue(node, true);
                }
            }
        }).observe(root, { childList: true, subtree: true, attributes: true,
            attributeFilter: ["src", "srcdoc", "data", "autoplay", "id", "hidden", "style"] });
        for (const event of ["play", "playing", "loadedmetadata", "volumechange"]) {
            root.addEventListener(event, e => { if (e.target.matches?.("audio,video")) stopMedia(e.target); }, true);
        }
        work.enqueue(root, true);
    }
    install("media", () => {
        const proto = page.HTMLMediaElement.prototype;
        const play = proto.play;
        replace(proto, "play", function(...args) {
            if (soundMuted()) this.muted = true;
            if (mediaBlocked(this)) {
                stopMedia(this);
                return page.Promise.reject(denied());
            }
            return Reflect.apply(play, this, args);
        });
        const muted = Object.getOwnPropertyDescriptor(proto, "muted");
        if (muted?.set && muted.configurable !== false) Object.defineProperty(proto, "muted", {
            get: muted.get,
            set: exportFunction(function(value) {
                return Reflect.apply(muted.set, this, [soundMuted() ? true : value]);
            }, page), configurable: true, enumerable: muted.enumerable
        });
        for (const name of ["src", "srcObject"]) {
            const descriptor = Object.getOwnPropertyDescriptor(proto, name);
            if (!descriptor?.set || descriptor.configurable === false) continue;
            Object.defineProperty(proto, name, {
                get: descriptor.get,
                set: exportFunction(function(value) {
                    if (mediaBlocked(this) && value !== "" && value !== null) return;
                    return Reflect.apply(descriptor.set, this, [value]);
                }, page),
                enumerable: descriptor.enumerable, configurable: true
            });
        }
    });
    // Preserve native media constructors: sites probe these during ordinary page startup.
    // Native Gecko session mute controls audio output; DOM/network guards block playback.
    install("speech", () => {
        const speech = page.speechSynthesis;
        if (!speech) return;
        const prototype = page.SpeechSynthesis?.prototype || speech;
        const speak = prototype.speak;
        replace(prototype, "speak", function(...args) {
            if (soundMuted()) return;
            return Reflect.apply(speak, this, args);
        });
        if (soundMuted()) window.speechSynthesis.cancel();
    });
    install("shadow DOM", () => {
        const attachShadow = page.Element.prototype.attachShadow;
        replace(page.Element.prototype, "attachShadow", function(...args) {
            const root = Reflect.apply(attachShadow, this, args);
            try { observe(root); } catch (_) {}
            return root;
        });
    });
    install("recognized game canvas", () => {
        const proto = page.HTMLCanvasElement?.prototype;
        if (!proto) return;
        const getContext = proto.getContext;
        replace(proto, "getContext", function(...args) {
            if (policy.gamesBlocking && knownGameCanvas(this)) return null;
            return Reflect.apply(getContext, this, args);
        });
    });
    // Stop direct game launch links while preserving the containing search/archive page.
    document.addEventListener("click", event => {
        if (!policy.gamesBlocking) return;
        const link = event.target.closest?.("a[href]");
        if (!link || !SafeRules.googleGameUrl(link.href)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!link.nextElementSibling?.hasAttribute("data-safebrowser-game-notice")) {
            const notice = document.createElement("span");
            notice.setAttribute("data-safebrowser-game-notice", "");
            notice.textContent = "Game blocked by browser policy";
            link.insertAdjacentElement("afterend", notice);
        }
    }, true);
    observe(document);
    // Preserve the existing sports widget policy.
    if (/^(?:www\.)?google\.com$/.test(location.hostname)) {
        const style = document.createElement("style");
        style.textContent = '[data-attrid="TLOsrpMatchHeader"],#match-feed,[class*="imso_"],[class*="imso-"],div[data-attrid*="sports"]{display:none!important}';
        const addStyle = () => (document.head || document.documentElement)?.appendChild(style);
        if (document.documentElement) addStyle();
        else document.addEventListener("DOMContentLoaded", addStyle, { once: true });
    }
    function applyPolicy(next) {
        try { policy = SafeRules.normalize(next); } catch (_) { return; }
        if (soundMuted()) {
            window.speechSynthesis?.cancel();
        }
        for (const reference of roots) {
            const root = reference.deref();
            if (root) work.enqueue(root, true);
            else roots.delete(reference);
        }
    }
    function connect() {
        try {
            const port = browser.runtime.connect({ name: "document-policy" });
            port.onMessage.addListener(msg => { if (msg.type === "POLICY_UPDATE") applyPolicy(msg.policy); });
            port.onDisconnect.addListener(() => setTimeout(connect, 1000));
        } catch (_) { setTimeout(connect, 1000); }
    }
    connect();
})();
