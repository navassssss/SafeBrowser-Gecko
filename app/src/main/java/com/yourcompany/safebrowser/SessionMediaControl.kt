package com.yourcompany.safebrowser

import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.MediaSession

/** The protected API constructor lets us mute before activation callbacks arrive. */
internal class SessionMediaControl(session: GeckoSession) : MediaSession(session)
