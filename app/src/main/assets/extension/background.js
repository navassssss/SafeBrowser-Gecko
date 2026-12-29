let policy = SafeRules.normalize(SafeRules.defaults);
let appPort = null;
let reconnectDelay = 1000;
let lastNotifyTime = 0;
const documents = new Set();
function notifyBlocked(reason) {
    if (appPort && Date.now() - lastNotifyTime > 3000) {
        lastNotifyTime = Date.now();
        try { appPort.postMessage({ type: "MEDIA_BLOCKED", mediaType: reason }); } catch (_) {}
    }
}
function connectToApp() {
    try {
        const port = browser.runtime.connectNative("safebrowser");
        appPort = port;
        port.onMessage.addListener(msg => {
            if (msg?.type !== "POLICY_UPDATE") return;
            try {
                const next = SafeRules.normalize(msg.policy);
                const changed = JSON.stringify(policy) !== JSON.stringify(next);
                policy = next;
                reconnectDelay = 1000;
                for (const document of changed ? documents : []) {
                    try { document.postMessage({ type: "POLICY_UPDATE", policy }); } catch (_) { documents.delete(document); }
                }
                port.postMessage({ type: "POLICY_READY", revision: msg.revision });
            } catch (error) { console.error("SafeBrowser rejected invalid policy", error); }
        });
        port.onDisconnect.addListener(() => {
            if (appPort === port) appPort = null;
            setTimeout(connectToApp, reconnectDelay);
            reconnectDelay = Math.min(reconnectDelay * 2, 30000);
        });
    } catch (_) {
        setTimeout(connectToApp, reconnectDelay);
        reconnectDelay = Math.min(reconnectDelay * 2, 30000);
    }
}
browser.runtime.onConnect.addListener(port => {
    if (port.name !== "document-policy") return;
    documents.add(port);
    port.postMessage({ type: "POLICY_UPDATE", policy });
    port.onDisconnect.addListener(() => documents.delete(port));
});
browser.webRequest.onBeforeRequest.addListener(details => {
    // Apply defaults immediately; the native policy connection must not stall browsing.
    const reason = SafeRules.requestReason(details, policy);
    if (reason) notifyBlocked(reason);
    return { cancel: !!reason };
}, { urls: ["<all_urls>"] }, ["blocking"]);
browser.webRequest.onHeadersReceived.addListener(details => {
    const reason = SafeRules.responseReason(details.responseHeaders || [], policy);
    if (reason) notifyBlocked(reason);
    return { cancel: !!reason };
}, { urls: ["<all_urls>"] }, ["blocking", "responseHeaders"]);
browser.runtime.onMessage.addListener(request => {
    if (request?.type === "GET_POLICY") return Promise.resolve({ policy });
});
connectToApp();
