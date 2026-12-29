const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const assets = path.join(__dirname, '../app/src/main/assets/extension');
const rules = require(path.join(assets, 'rules.js'));
const strict = rules.normalize(rules.defaults);
const request = (url, type = 'xmlhttprequest', p = strict) => rules.requestReason({ url, type }, p);

test('extensionless media is blocked by response type, including parameters and case', () => {
    for (const mime of ['audio/mpeg', 'Audio/ogg; codecs=opus', 'video/mp4', 'application/dash+xml', 'application/vnd.apple.mpegurl']) {
        assert.ok(rules.responseReason([{ name: 'Content-Type', value: mime }], strict));
    }
    for (const mime of ['text/html', 'application/json', 'text/event-stream', 'image/png', 'application/pdf']) {
        assert.equal(rules.responseReason([{ name: 'content-type', value: mime }], strict), null);
    }
});
test('signed media URLs and attachment filenames are blocked', () => {
    assert.equal(request('https://example.test/file.mp3?signature=123'), 'Audio');
    assert.equal(request('https://example.test/file.mp4#fragment'), 'Video');
    assert.equal(rules.responseReason([{ name: 'Content-Disposition', value: "attachment; filename*=UTF-8''voice%2Emp3" }], strict), 'Audio');
});
test('game embeds and engines are blocked without blocking their parent pages or graphics APIs', () => {
    assert.equal(request('https://poki.com/', 'main_frame'), null);
    assert.equal(request('https://poki.com/game', 'sub_frame'), 'Game');
    assert.equal(request('https://example.test/phaser.min.js', 'script'), 'Game');
    assert.equal(request('https://example.test/Build/racing.loader.js', 'script'), 'Game');
    assert.equal(request('https://example.test/chart.js', 'script'), null);
    assert.equal(request('https://notpoki.com/embed', 'sub_frame'), null);
    const p = { ...strict, gameUrlPrefixes: ['https://example.test/play'] };
    assert.equal(request('https://example.test/play/racing', 'sub_frame', p), 'Game');
    assert.equal(request('https://example.test/player-profile', 'sub_frame', p), null);
});
test('media enforcement still applies on authentication exceptions', () => {
    const p = { ...strict, whitelistedDomains: ['accounts.google.com'], blockedDomains: ['google.com'] };
    assert.equal(request('https://accounts.google.com/login', 'main_frame', p), null);
    assert.equal(request('https://accounts.google.com/voice.mp3', 'xmlhttprequest', p), 'Audio');
});
test('separate flags do not overblock known allowed media and malformed updates reject', () => {
    const p = { ...strict, videoBlocking: false, gamesBlocking: false };
    assert.equal(request('https://example.test/movie.mp4', 'media', p), null);
    assert.equal(request('https://poki.com/game', 'sub_frame', p), null);
    assert.equal(request('https://example.test/sound.mp3', 'media', p), 'Audio');
    assert.throws(() => rules.normalize({ audioBlocking: 'false' }));
    assert.throws(() => rules.normalize({ blockedDomains: [null] }));
});

function event() {
    const listeners = [];
    return { addListener: fn => listeners.push(fn), emit: (...args) => listeners.map(fn => fn(...args)) };
}
test('background allows startup browsing with media defaults and retains policy after disconnect or invalid update', () => {
    const native = { onMessage: event(), onDisconnect: event(), sent: [], postMessage(msg) { this.sent.push(msg); } };
    const browser = { runtime: { connectNative: () => native, onConnect: event(), onMessage: event() },
        webRequest: { onBeforeRequest: event(), onHeadersReceived: event() } };
    const sandbox = vm.createContext({ browser, URL, console, setTimeout() {} });
    vm.runInContext(fs.readFileSync(path.join(assets, 'rules.js'), 'utf8'), sandbox);
    vm.runInContext(fs.readFileSync(path.join(assets, 'background.js'), 'utf8'), sandbox);
    const check = url => browser.webRequest.onBeforeRequest.emit({ url, type: 'main_frame' })[0].cancel;
    assert.equal(check('https://example.test'), false);
    assert.equal(check('https://example.test/sound.mp3'), true, 'default media protection applies before native connection');
    native.onMessage.emit({ type: 'POLICY_UPDATE', revision: 1, policy: strict });
    assert.equal(native.sent.at(-1).type, 'POLICY_READY');
    assert.equal(check('https://example.test'), false);
    const document = { name: 'document-policy', onDisconnect: event(), sent: [], postMessage(msg) { this.sent.push(msg); } };
    browser.runtime.onConnect.emit(document);
    native.onMessage.emit({ type: 'POLICY_UPDATE', revision: 2, policy: { ...strict, gamesBlocking: false } });
    assert.equal(document.sent.at(-1).policy.gamesBlocking, false);
    const deliveries = document.sent.length;
    native.onMessage.emit({ type: 'POLICY_UPDATE', revision: 4, policy: { ...strict, gamesBlocking: false } });
    assert.equal(document.sent.length, deliveries, 'unchanged refresh does not rescan every document');
    assert.equal(native.sent.at(-1).revision, 4, 'unchanged policy still acknowledges native readiness');
    native.onMessage.emit({ type: 'POLICY_UPDATE', revision: 3, policy: { audioBlocking: 'false' } });
    assert.equal(check('https://example.test/sound.mp3'), true);
    native.onDisconnect.emit();
    assert.equal(check('https://example.test'), false, 'disconnect must not stall normal browsing');
    assert.equal(check('https://example.test/sound.mp3'), true);
});

test('document guards preserve native API initialization while blocking media playback and speech', async () => {
    class Media { constructor() { this.localName = 'audio'; this.paused = true; this._muted = false; }
        get muted() { return this._muted; } set muted(value) { this._muted = value; }
        play() { return Promise.resolve('played'); }
        querySelectorAll() { return []; } hasAttribute() { return false; } }
    class AudioContext { resume() { return Promise.resolve(); } close() { return Promise.resolve(); } }
    class Element { attachShadow() { return document; } }
    class Canvas { constructor(id) { this.localName = 'canvas'; this.id = id; } getContext() { return 'context'; } }
    const speech = { speak() { return 'spoken'; }, cancel() {} };
    const page = { HTMLMediaElement: Media, HTMLCanvasElement: Canvas, Element, AudioContext, RTCPeerConnection: class {}, MediaSource: class {},
        speechSynthesis: speech, DOMException, Promise };
    const document = { nodeType: 9, querySelectorAll: () => [], addEventListener() {} };
    const port = { onMessage: event(), onDisconnect: event() };
    const sandbox = vm.createContext({ window: { wrappedJSObject: page, speechSynthesis: speech }, document,
        location: { hostname: 'example.test' }, Node: { ELEMENT_NODE: 1 }, console, URL,
        MutationObserver: class { observe() {} }, exportFunction: fn => fn, setTimeout() {},
        browser: { runtime: { connect: () => port } } });
    vm.runInContext(fs.readFileSync(path.join(assets, 'rules.js'), 'utf8'), sandbox);
    vm.runInContext(fs.readFileSync(path.join(assets, 'dom-work.js'), 'utf8'), sandbox);
    vm.runInContext(fs.readFileSync(path.join(assets, 'content.js'), 'utf8'), sandbox);
    assert.equal(page.AudioContext, AudioContext);
    assert.ok(new page.AudioContext());
    assert.equal(page.AudioContext.prototype.constructor, AudioContext);
    await new page.AudioContext().resume();
    assert.ok(new page.MediaSource());
    assert.equal(new Canvas('unity-canvas').getContext('webgl'), null);
    assert.equal(new Canvas('chart').getContext('2d'), 'context');
    assert.equal(page.speechSynthesis.speak('hello'), undefined);
    assert.ok(new page.RTCPeerConnection());
    await assert.rejects(new Media().play(), { name: 'NotAllowedError' });
    port.onMessage.emit({ type: 'POLICY_UPDATE', policy: { ...strict, audioBlocking: false, videoBlocking: false } });
    assert.equal(page.AudioContext, AudioContext);
    assert.ok(new page.AudioContext());
    assert.equal(page.speechSynthesis.speak('hello'), undefined);
    const mutedMedia = new Media();
    assert.equal(await mutedMedia.play(), 'played');
    mutedMedia.muted = false;
    assert.equal(mutedMedia.muted, true, 'page cannot override full mute');
    port.onMessage.emit({ type: 'POLICY_UPDATE', policy: { ...strict, fullMute: false, audioBlocking: false, videoBlocking: false } });
    assert.ok(new page.AudioContext());
    assert.equal(await new Media().play(), 'played');
});

test('DOM work on large pages yields between chunks and deduplicates repeated changes', () => {
    const DomWork = require(path.join(assets, 'dom-work.js'));
    const callbacks = [];
    const seen = [];
    const root = {};
    const work = DomWork.create(node => seen.push(node), function* (node) {
        yield node;
        for (let i = 0; i < 5000; i++) yield i;
    }, fn => callbacks.push(fn), 100);
    for (let i = 0; i < 1000; i++) work.enqueue(root, true);
    assert.equal(callbacks.length, 1);
    callbacks.shift()();
    assert.equal(seen.length, 100);
    assert.equal(callbacks.length, 1);
    while (callbacks.length) callbacks.shift()();
    assert.equal(seen.length, 5001);
});

test('a page fighting DOM enforcement cannot monopolize one queue turn', () => {
    const DomWork = require(path.join(assets, 'dom-work.js'));
    const callbacks = [];
    const node = {};
    let visits = 0;
    const work = DomWork.create(value => { visits++; work.enqueue(value); }, function* () {}, fn => callbacks.push(fn), 100);
    work.enqueue(node);
    callbacks.shift()();
    assert.ok(visits > 0 && visits <= 100);
    assert.equal(callbacks.length, 1, 'more work is deferred to a new event-loop turn');
});

// The same policy must allow text APIs and authentication while retaining media rules.
test('navigation keywords do not cancel text APIs, asset hashes or authentication tokens', () => {
    const p = { ...strict, blockedKeywords: ['vpn'] };
    assert.equal(request('https://chatgpt.com/backend-api/conversation?cursor=vpn', 'xmlhttprequest', p), null);
    assert.equal(request('https://cdn.oaistatic.com/assets/avpn123.js', 'script', p), null);
    assert.equal(request('https://chatgpt.com/auth/callback?state=vpn', 'main_frame', p), null);
    assert.equal(request('https://example.test/vpn', 'main_frame', p), 'Keyword');
    assert.equal(request('https://example.test/vpn', 'sub_frame', p), 'Keyword');
    assert.equal(request('https://chatgpt.com/voice.mp3', 'xmlhttprequest', p), 'Audio');
    assert.equal(request('https://chatgpt.com/video.mp4', 'xmlhttprequest', p), 'Video');
    assert.equal(request('https://blocked.test/api', 'xmlhttprequest', { ...p, blockedDomains: ['blocked.test'] }), 'Domain');
});

test('Google Snake and Block Breaker components are blocked without blocking Search or sign-in', () => {
    for (const game of ['snake_arcade', 'block_breaker']) {
        const url = 'https://www.google.com/fbx?fbx=' + game;
        assert.equal(request(url, 'sub_frame'), 'Game');
        assert.equal(request(url, 'main_frame'), null, 'document is preserved; game resources are blocked');
        assert.equal(rules.requestReason({ url: 'https://www.google.com/xjs/game.js', type: 'script', documentUrl: url }, strict), 'Game');
        assert.equal(request('https://www.google.com/logos/fnbx/' + game + '/game.js', 'script'), 'Game');
        assert.equal(request(url, 'sub_frame', { ...strict, gamesBlocking: false }), null);
    }
    for (const url of ['https://www.google.com/search?q=snake', 'https://www.google.com/search?q=block+breaker',
        'https://accounts.google.com/signin', 'https://aistudio.google.com/',
        'https://www.google.com/fbx?fbx=calculator', 'https://www.google.com.evil.test/fbx?fbx=snake_arcade',
        'https://www.google.com/logos/fnbx/calculator/app.js']) {
        assert.equal(request(url, 'sub_frame'), null);
    }
});

test('Google funbox games, interactive Doodles and game hosts are covered with utility exceptions', () => {
    for (const game of ['solitaire', 'minesweeper', 'tic_tac_toe', 'pacman', 'memory', 'new_game']) {
        assert.equal(request('https://www.google.co.in/fbx?fbx=' + game, 'sub_frame'), 'Game');
        assert.equal(request('https://www.google.com/logos/fnbx/' + game + '/game.js', 'script'), 'Game');
    }
    for (const url of ['https://www.google.com/logos/2020/kitsune/rc6/kitsune20.html',
        'https://www.google.com/logos/2026/newgame/main.js', 'https://gamesnacks.com/embed/game',
        'https://snake.googlemaps.com/', 'https://santatracker.google.com/']) {
        assert.equal(request(url, 'sub_frame'), 'Game');
        assert.equal(request(url, 'main_frame'), null);
        assert.equal(request(url, 'sub_frame', { ...strict, gamesBlocking: false }), null);
    }
    for (const url of ['https://www.google.com/fbx?fbx=calculator',
        'https://www.google.com/fbx?fbx=timer', 'https://www.google.com/logos/fnbx/color_picker/main.js',
        'https://www.google.com/logos/2026/logo.png', 'https://doodles.google/',
        'https://accounts.google.com/signin', 'https://aistudio.google.com/',
        'https://www.google.com/search?q=minesweeper', 'https://www.google.com/xjs/search.js']) {
        assert.equal(request(url, 'script'), null);
    }
});
