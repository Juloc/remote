# Which keys reach the machine

What a session page gets of the keyboard and the mouse, and what is done with it (`keys-grab.js`, `kb-lock.js`; decision 45). Measured on 23 Dec 2026 in Chromium 156 on Linux (X11, openbox) with key presses made at the X level, not through DevTools: those skip the browser's own shortcuts. "Yes": the page gets the key and `preventDefault` stops the browser's own answer.

| Key | Tab | App window (installed, or `--app=`) | Full screen without the lock | Full screen with the lock |
|---|---|---|---|---|
| Ctrl+W, T, N, Ctrl+Shift+N, Ctrl+Shift+T, Ctrl+Shift+W, Ctrl+F4, Ctrl+Tab | **no** | yes | yes | yes |
| Ctrl+1, R, L, P, F, J, D, H, Ctrl+F5, Ctrl+Plus, Ctrl+Shift+I, F1, F5, F10, F12 | yes | yes | yes | yes |
| F11 | yes | yes | no (ends it) | yes |
| Alt+Left, Alt+Right, Backspace, Ctrl+Esc (L) | yes | yes | yes | yes |
| Esc | yes | yes | no (ends it) | yes; held for 2 s it ends full screen |
| Windows key alone (L) | yes | yes | yes | yes |
| Alt+Tab, Alt+F4, Alt+Space (L) | no | no | no | yes |
| Mouse 4 and 5 | yes | yes | yes | yes |

**In a frame of another origin** every column is the same: the frame with the focus gets the keys. Only the lock differs: `navigator.keyboard.lock()` called in a frame is refused, also of the same origin and with every `allow` value tried ("must be called from a primary top-level browsing context"). When the page at the top locks, all keys reach the frame, whether the frame or the top page is in full screen. A frame needs `allow="fullscreen"` for its own full screen; the lock needs no word in `allow`.

**Mouse 4 and 5.** The browser steps through the history on `mouseup`. `preventDefault` on `mouseup` stops it; on `mousedown` or `auxclick` it does not. On `pointerdown` it makes things worse: no `mouseup` follows, so nothing can stop the step.

**A step back** by the button of the browser cannot be prevented. A second entry of the history lies on top of the page, and `history.forward()` answers the step. Pushing a new entry each time instead lets the browser skip the page at the second press, because no person made the entry.

**Windows (not measured; the rows with (L) hold for Linux only).** What a page of a tab does not get is the same list in Chromium's code for all systems (`browser_command_controller.cc`, `IsReservedCommandOrKey`): nothing is kept back in an app window, and in full screen only the end of full screen. Without the lock Windows itself takes Alt+Tab, the Windows key with its combinations, and Ctrl+Esc. With the lock Chromium catches Alt, Ctrl and the Windows key before Windows does (`modifier_keyboard_hook_win.cc`: only in full screen and with the focus). Ctrl+Alt+Del never reaches a page (the [Keyboard Lock draft](https://wicg.github.io/keyboard-lock/)); it is in the Keys menu. Win+L is probably the same. The permission question for the lock that Chrome announced [was not launched](https://developer.chrome.com/blog/keyboard-lock-pointer-lock-permission). Firefox and Safari have no lock.

## What the page does

- While a session is open, its page is in front and the person did not leave it, every key goes to the machine and is stopped in the browser. Fields of the page (search, login, vault) keep their keys. A terminal stops only shortcuts (`browserKey`); characters, dead keys, AltGr, copy and paste come as before.
- **Ways out:** Ctrl+Alt+Shift pressed and let go alone; the right Ctrl alone (off at first; Keys menu, "Give the keys back to the browser"). Everything pressed on the machine is let go, and the keys are the browser's until a press into the session. In full screen the bar at the top edge is the third: the keys are the browser's only while the mouse is on it or a menu of it is open; back over the picture they are the machine's again without a press. The line that says so comes once per way out on a device.
- **Ctrl+W of a tab, Alt+F4:** no page can stop these, so the browser asks before it closes the page: with Ctrl held only in a tab (an app window hands Ctrl+W out), with Alt held everywhere, never for a click on the cross. Ctrl+T, N and Tab of a tab cannot be stopped: use the app window.

## What the JulOS desk has to do

The lock belongs to the page at the top, so the desk takes it for the window. Until it does, everything works except Esc, Alt+Tab, Alt+F4 and the Windows key in full screen.

1. The frame: `allow="fullscreen; clipboard-read; clipboard-write; microphone"`.
2. Listen for `{ t: 'base.desk.keys', all: true | false }`, only from the frame's own `contentWindow` and at the app's exact origin. `all: true`: this session wants all keys. Forget it when the frame loads again or closes.
3. When `all` is true, this window is the front one and `document.fullscreenElement` is set (the frame, or the desk itself): `navigator.keyboard.lock()` without a list. Else `navigator.keyboard.unlock()`. Check again on every message, on `fullscreenchange` and when another window comes to the front.
4. Optional: answer `{ t: 'base.desk.keys', locked: true | false }` to the frame, at the app's origin; it shows its hint then.
