# Content blocking verification

The browser permits general browsing. Existing explicit domain/keyword blocks still
deny pages. Media and recognized game components are suppressed independently of
their parent page. This is not a universal game classifier or a page/image content
classifier. Canvas, WebGL, WebAssembly, WebSocket and JavaScript remain available
for legitimate apps. Unknown, renamed or custom games can evade the game rules.

## Policy

The existing `audio_blocking` and `video_blocking` flags remain. New fields:

- `full_mute`: boolean, defaults to true; silences all sessions independently of audio blocking. See [stability and mute details](STABILITY.md).
- `games_blocking`: boolean, defaults to true.
- `game_domains`: optional replacement list of game embed hosts (subdomains match).
- `game_url_prefixes`: optional full URL prefixes for game embeds; origin and path
  boundaries are checked. These rules block embeds, not top-level HTML pages.

Game protection blocks recognized Phaser/Unity loader URLs, recognized game
iframes/objects/embeds, and hides canvases with common game-engine IDs. It does not
stop all computation belonging to a hidden canvas. Add narrow rules for confirmed
escapes instead of disabling all page graphics. The local worker has the game
toggle and publishes these fields; it must be deployed separately to expose the
toggle on the live admin server. Older server responses default to games enabled.

Native muting is set before session opening; synchronous Firefox compartment
guards supplement it. Known HTTP media is blocked by extension and response MIME,
including fetch/XHR. Unknown binary/JSON payloads cannot be classified perfectly.
AudioContext, WebRTC and MSE constructors remain native so feature detection and
page initialization do not throw policy errors. Generated audio relies on native
session mute; received media remains subject to DOM playback guards. Speech calls
are ignored while muted. Media controls remain muted/paused as a backup. Policy changes reach existing documents; reload after
relaxing a policy to restore elements/sources previously removed by enforcement.

Filtered DNS uses TRR-only mode; resolver failures do not fall back to normal DNS.
An administrator can still explicitly select `none`. Family filter and Adult
filter differ: Family includes the provider's mixed-content restrictions.
SafeSearch relies on the provider where supported; the app is not an image or page
classifier. DNS cannot inspect individual pages/images on an allowed host.
Runtime DNS changes apply immediately, but existing connections/resolved content
can outlive a change; restart the app when validating a DNS policy transition.

## Automated checks

Run `node --test tests/blocking.test.cjs` and the Android debug build. The Node
tests exercise policy classification, nonblocking startup, live updates, malformed
updates and API guards in a mock compartment. They do not prove Firefox bridge,
audio-device or DNS behavior.

For the x86_64 emulator, build with `-I tests/emulator.init.gradle`. This uses the
separate `com.yourcompany.safebrowser.blockingtest` package. Start
`node tests/browser-probe.cjs`, forward port 18766 with adb reverse, and open
`http://127.0.0.1:18766/` in that package. The probe uses a strict script CSP and
reports its results to the local server. Rebuild normally afterwards to produce
the arm64 APK for the production package.

## Device acceptance matrix

- ChatGPT read-aloud and voice, and another AI chat app; confirm text still works.
- AudioContext oscillators/decoded audio/worklets, speech synthesis, detached Audio,
  HTML video autoplay, WebRTC, MSE, blob/data sources, shadow roots, empty/srcdoc
  and cross-origin frames, worker-assisted playback.
- Recognized game embeds and game engines; custom Canvas game to demonstrate
  classifier limits; charts, PDFs, text chat and authentication as positive controls.
- Cold start, prewarmed tabs, popup tabs, process recovery, extension failure,
  policy refresh/reconnect, policy relaxation and all four audio/video combinations.
- Filtered DNS outage, Wi-Fi/mobile transitions, cached pages and resolver changes.
- Media MIME/filename downloads, redirects, and external-player intent attempts.

Do not claim universal silence or complete game prevention from a successful
mock/probe run. Verify audible output on the target arm64 tablet, especially
speech synthesis and fresh-frame paths, before fleet rollout.

## Current verification status

Ten Node regression tests passed and Android debug builds succeeded. The isolated
emulator APK installed, but automatic approval review rejected launching its test
page (`blocked by policy`). No browser probe results or real ChatGPT audio results
were obtained. The test app uses its own package and does not replace the installed
production app. The local admin worker changes have not been deployed.

## Startup availability

Browsing and downloads no longer wait for the extension/native policy handshake.
The wait toast, timeout dialog and pending-navigation queue have been removed.
Native cached navigation rules and session mute remain active; the extension uses
its default media/game rules until policy arrives and retains its last policy on
connection loss. If extension installation fails, its subresource/API protections
may be unavailable, but the app does not force the user to close it. Logout still
blocks new navigation and downloads during cleanup. Filtered DNS settings are
unchanged; the removed wait was a local extension connection, not a network-speed
check.

## ChatGPT compatibility correction

Navigation keywords now match host/path only, not query strings, and the extension
no longer applies keywords to scripts or API requests. Explicit domain rules and
media MIME/extension checks still apply to those requests. This deliberately stops
keyword enforcement on search-query text; use explicit domain rules for prohibited
sites. Native navigation checks follow the same host/path semantics.

Regression tests cover native constructor identity and startup, JSON/event-stream
responses, asset names and authentication queries containing a blocked keyword,
and continued media/domain blocking. Actual ChatGPT conversation loading and
streaming, plus native mute on a tablet, still require device verification. The
reported ChatGPT error has not been reproduced, so this is a compatibility correction,
not a confirmed diagnosis of the user's particular failing request.

## Google game coverage

Google funbox documents and resources are denied by namespace, with explicit
utility exceptions (calculator, timer, color picker, etc.). Interactive Doodle
HTML/scripts/WASM under Google's logo namespaces, GameSnacks, Maps Snake and
Santa Tracker game contexts are also recognized. Parent search/archive pages and
ordinary Doodle images remain accessible. This intentionally restricts interactive
Doodles, including ones that are interactive art rather than competitive games.
New utility identifiers need review; these rules default to denying unknown funbox
identifiers. Google may ship inline games outside these namespaces, so a successful
unit test does not establish universal Google game coverage. Verify actual Search
Play cards, direct game links, new tabs, and disabled game-policy behavior on-device.
