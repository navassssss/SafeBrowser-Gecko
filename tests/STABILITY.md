# Stability and full mute changes

The reported tablet freeze has not been reproduced. These fixes address concrete
code-level failure paths, not a measured device performance baseline.

## Findings and fixes

- The content script performed overlapping subtree queries, including scanning all
  elements on each added subtree. Enforcement could also fight a site's mutation
  observer in an uninterrupted microtask loop. DOM work now coalesces duplicate
  requests and yields after at most 200 iterator steps per task. Native session
  mute and synchronous API guards remain immediate.
- Shadow roots were kept in a strong collection for the document's lifetime.
  Policy rescans now hold weak references. An unchanged policy refresh does not
  broadcast another full-document rescan.
- Favicon requests spawned unbounded threads, had no timeout, and did not close
  their input streams. A bounded executor, five-second connection/read timeouts,
  stream closing, disconnects and stale-result checks replace that path.
- Prewarm callbacks could survive activity destruction and open new sessions.
  Prewarming is deduplicated, background sessions are inactive, callbacks are
  cancelled during teardown, and late extension installation/connection callbacks
  cannot revive a destroyed activity.
- Android renderer termination (`onKill`) had no handler. It now uses tab recovery;
  slow scripts are stopped, and a killed background session is recreated before it
  is attached to the view. Recreated tabs drop stale media handles and progress.
- The load watchdog only hid the spinner. It now explains how to recover, and the
  menu offers Restart current tab with an unsaved-work confirmation. A slow load
  does not automatically discard forms or restart other tabs.
- Startup cleared HTTP/image caches every time. That unconditional clear is
  removed. Existing cookie/session-clearing behavior remains; policy DNS changes
  still clear caches as before.

## Full mute

`full_mute` is a separate administrator boolean, default true. It is cached in
BlocklistCache and does not get cleared with browsing history. Effective native
mute is `full_mute || audio_blocking`. Every created, prewarmed, popup and recovered
session uses it before opening; policy updates, resume, tab switches and playback
callbacks reapply it. The student menu displays sound policy but cannot disable it.

Page guards enforce muted media elements, prevent scripted unmuting, and deny Web
Audio and speech output while full mute is enabled. The administrator can allow
silent HTML media without turning audio blocking on. Generated audio APIs are
disabled rather than allowed to run silently. Full mute never changes Android's
device-wide volume and does not control audio from other applications.

The local worker exposes the administrator toggle. No server deployment was done;
older server responses without `full_mute` use the default enabled behavior.

## Verification

Run `node --test tests/blocking.test.cjs` and the Android debug build. The tests
include a 5,000-node work queue, 1,000 duplicate mutations, a repeatedly fighting
node, unchanged-policy delivery, and audio/speech guards while audio blocking is
disabled but full mute remains enabled. These are mocks, not a tablet audio test.

Device checks still needed: reproduce the original freeze, long text-chat sessions,
many tabs, low-memory renderer termination, repeated open/close, app resume, and
audible output from ChatGPT, Web Audio, speech synthesis and nested frames. No claim
is made that every freeze is fixed or that audible output has been verified on the
target tablet.

## Version 1.8 school mute policy

The Android app now always publishes fullMute=true and mutes every Gecko session.
Cached or remote full_mute=false no longer enables sound in this school build.
The speech guard ignores speech synthesis while muted; native media constructors
remain available to preserve page compatibility. Verify actual audible silence on
the target tablet before rollout; mock tests do not measure audio output.

