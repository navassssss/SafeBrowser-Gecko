# Logout

Menu > Logout asks for confirmation, stops all tabs/prewarmed sessions and app
writers, waits for Gecko `StorageController.ClearFlags.ALL`, clears local browsing
preferences, history, download records and local domain-tracking records, then
removes the app task from Recents. App cache/code-cache/external-cache contents are
deleted on a worker thread. Incomplete downloads tracked by this app are cancelled.

BlocklistCache is deliberately preserved so administrator filtering and mute
settings remain enforced on next launch. Completed files exported to shared
Downloads/Documents folders are preserved. Logout does not delete records already
sent to the administrator's server, uninstall the app, or reset Android app
permissions. It clears browser data, not the entire Android application profile.

A persisted pending marker is written before cleanup. Errors leave browsing
closed and present Retry; interrupted cleanup is retried on next launch before
loading pages. The marker is removed only after local cleanup succeeds. The task
is not closed on the assumption that asynchronous Gecko clearing has completed.

## Validation

`gradle :app:testDebugUnitTest :app:assembleDebug` exercises cache contents removal,
preservation of the cache root and neighboring downloaded files, safe retries and
rejection of symbolic links escaping the cache root (skipped where symlinks are
unavailable). Tests use temporary directories, never actual user cache/data.

Device acceptance still needed: sign into test sites, populate localStorage/
IndexedDB/service workers and caches, logout and reopen; confirm no sessions or
history remain, protection settings persist, downloaded files remain, and failure
or process interruption cannot reopen browsing before cleanup is retried.
