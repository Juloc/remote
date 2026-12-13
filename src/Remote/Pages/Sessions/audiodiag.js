/* =====================================================================
 * Mikrofon einer Stream-Sitzung: der Zustand der Freigabe und der Hinweis bei verweigerter Freigabe (wie clipperm.js bei der Zwischenablage).
 * Texte stehen in den Woerterbuechern (audio.*).
 * ===================================================================== */
import { t, tk } from './i18n.js';
import { browserKind } from './clipperm.js';

/** Zustand der Mikrofon-Freigabe: 'granted' | 'prompt' | 'denied' | 'unknown' (der Browser nennt ihn nicht, zum Beispiel Safari aelter als 16). Wirft nie. */
export async function micPermission(nav = globalThis.navigator) {
  try {
    const r = await nav.permissions.query({ name: 'microphone' });
    return r && ['granted', 'prompt', 'denied'].includes(r.state) ? r.state : 'unknown';
  } catch { return 'unknown'; }
}

/** Hinweis nach einem Nein: wie die Seite das Mikrofon wieder bekommt (je nach Browser). */
export function micDeniedHint(kind = browserKind()) {
  switch (kind) {
    case 'firefox': return t(tk('audio.deniedFirefox'));
    case 'ios': case 'safari': return t(tk('audio.deniedSafari'));
    case 'android': return t(tk('audio.deniedAndroid'));
    case 'chromium': return t(tk('audio.deniedChromium'));
    default: return t(tk('audio.deniedOther'));
  }
}
