# Changelog

Versions follow SemVer. The version stands in `Directory.Build.props`.

## Unreleased

- A page for people on GitHub, with pictures; installs from one file
- Whoever loses access loses it here at once: terminals, desktops, transfers and waiting questions
- Who loses access loses it at once: running and waiting desktops and terminals end, copies, uploads and downloads stop
- A remembered certificate is never left out, a folder as a ZIP says what is missing, several accounts on one computer
- A VNC computer whose certificate is remembered is only reached encrypted; if it no longer offers that, the page says so and you decide whether to forget the certificate
- A screen larger than about two 4K screens is not shown; the page names its size
- Two 4K screens have room: the app may use up to 512 MB of memory
- A desktop session that meets an unexpected error ends with a message and frees its place
- A folder as a ZIP says when something is missing: the list is inside the archive and the page tells you; a folder with too many entries or levels is not packed at all
- A page no longer fails now and then right after somebody clicked on; the newest shared parts
- On a phone the picture stays where it is while you type
- On a phone the picture stays where it is while you type; it moved up with every letter until only white was left
- A turned phone keeps the phone view, ways out of an app stay inside the desk, an open page notices a new version
- Language, light or dark, colour, density and time zone come from JulOS; each may still be set here
- New framework 2.0.1-dev.174; the session page is unchanged
- A minimised window keeps the size of its picture
- A minimised window keeps the size of its picture: the small sizes it passes through on its way to the taskbar no longer count
- The pointer reaches the whole desktop again after it became larger
- The pointer reaches the whole desktop again after it became larger (it stopped where the desktop ended at the sign-in, often in the middle)
- The pointer stays right after a reconnect and when the picture changes its size, and nothing typed in that second is lost
- When the picture changes its size, as after a reconnect, the pointer stays on its place of the desktop, and what is typed or clicked in the second the machine is connected again is no longer lost
- After a reconnect the first click, tap and turn of the wheel land where the pointer is (they went to the top left corner until the pointer was moved)
- On a phone two fingers scroll at the pointer, also at the edge of a zoomed picture
- On a phone two fingers scroll what is under the pointer (they scrolled what lay under the fingers), and at the edge of a zoomed picture they go on scrolling the machine
- On a phone a tap clicks where the pointer is seen, and the picture stays when the keyboard opens
- On a phone used as a touchpad a tap clicks where the pointer is seen, also after the keyboard opened or closed (it clicked in the middle), and the picture above the keyboard shows the pointer
- On a phone, Enter reaches the machine again and stands in the key row; the typing field is the one of the old JulOS
- On a phone, Enter reaches the machine again (Android jumped into another hidden field instead, and the picture shrank); the typing field is the one of JulOS 0.37 again, Enter stands in the key row, pasted lines stay lines,
  the sheet of keys stays open after a key, and full screen and zoom can be put into the row
- Every page has one list of actions at every width, no press changes a page by script, dialogs are windows over the page, phone messages arrive at once
- Pages no longer move while they load on a slow connection, and no page goes through a service worker any more; notifications stay.
- The app keeps its bar of places inside JulOS on a phone; wide windows on a computer.
- The newest shared base (2.0.1-dev.135): when JulOS refuses a permission, the page says why instead of showing the same page again.
- Changed: leaving a terminal no longer ends it. Back on the phone or in the browser, the arrow of the JulOS window, a closed tab: the shell goes on for the keep time (setting "keep time", 5 minutes unless changed) and comes back with what it wrote meanwhile. "Trennen", "Abmelden" and signing out still end it. With the keep time set to 0 the page asks before it leaves.
- Fixed: the "+ Computer" key in a JulOS window has the accent colour you chose in JulOS, not always violet.
- Changed: in a window of JulOS the start page has one line only: the name, "+ Computer" in violet and the window keys. The second row with the name and the profile is gone.
- Changed: while you pull at the edge of a window, the picture of a computer or a terminal holds still and is fitted once when you let go.
- Changed: in a very wide window of JulOS the title bar names processor, memory and disk beside their values.
- Fixed: in a window of JulOS, after going back the machine can be opened again in the same window, and the "+ Computer" key no longer stays on the pages behind the start page.
- Changed: the bar of a session: all menus in one bar, signs in two tones as in the other apps, and every key answers the mouse. Memory and disk show their sizes with a bar beside them, the processor its percent.
- Changed: the time of the line stands in the menu "Connection"; the bar shows it only when the line is slow or lost.
- Fixed: now and then a file or folder fetched from a computer stood still and gave up after half a minute.
- Fixed: minimising a window in JulOS and bringing it back made the computer build its desktop anew. Now nothing changes: the connection stays and the picture is there at once.
- Fixed: while the resolution changed the picture was stretched. It keeps its shape now, a short word says that it is being fitted, and if that fails you can try again. While you pull at a window nothing is asked of the computer.
- Fixed: in a window of JulOS narrower than 1000 px the picture of a computer was soft; it is sharp now.
- Changed: the look of 23 December: one flat bar with a sign and a word per menu, a start page with your computers as pictures, on a phone only the picture and one row of keys, everything in violet.
- Added: the menu "Files": this device beside the computer, with what is on its way and what arrived. A desktop shows its files when you have a terminal connection to the same computer.
- Added: the menu "Clipboard" with a search, where each entry was copied, a pin, the direction, and a way to give a text to another open computer.
- Added: go on with a session on your phone or PC, notes of a connection, draw the picture again.
- Changed: a terminal no longer shows the key of a computer it knows; only a new or changed one is told.
- Fixed: a second session to the same Linux desktop takes it from the first window; that one now says so and offers to take it back, instead of "the line broke".
- Fixed: in a window of JulOS a terminal showed neither the load of the computer nor the time of the line; a narrow window now shows the menus as signs and keeps the numbers, each in its own colour.
- Added: processor, memory and disk of the computer in the bar of its session, with the exact sizes and every disk at a press. It comes from the JulOS agent, or on Linux over your open terminal.
- Changed: no two of your computers have the same letters in their mark any more; words like "on" or "auf" give no letter.
- Fixed: a second tab in a terminal broke the page; a second session now opens in a window of JulOS too; a narrow window there keeps its bar.
- Changed: while JulOS does not answer for a moment, the start page keeps showing your computers.
- Fixed: a computer that is switched off or loses its network is told after about half a minute; before, its last picture stayed as if all were well.
- Added: a terminal shows its last picture on the start page too; the switch for pictures in the settings covers both.
- Fixed: a text copied here earlier no longer wins over a file you copied on the computer afterwards.
- Fixed: with pictures passed on from the computer (H.264 of xrdp 0.10.7 or Windows) dark was too dark and light too light.
- Fixed: newer Intel graphics cards broke off with H.265 after the first picture, and from then on the processor made all pictures. H.265 now works on them, and if it ever fails, H.264 on the graphics card takes over before the processor does.
- Fixed: in JulOS on a phone "Open" of a computer and the switch to another open one work; Back leads to the list.
- Added: files and folders copied on one computer can be pasted on another with Ctrl+V, as long as both are open; before, an older text was pasted.
- Changed: a file copied on the computer is saved with one press on the line that tells it.
- Fixed: a connection with the US keyboard layout to a Linux desktop says when a sign such as € cannot be typed, instead of dropping it.
- Fixed: a pinch zooms only the picture, never the page around it.
- Fixed: a session in a narrow window of a computer takes the keys as soon as it is in front.
- Added: in JulOS each open computer can be its own group in the taskbar, with the names and pictures of its programs (needs the JulOS version that shows groups).
- Fixed: signs such as | @ { } typed with Shift (a US keyboard) reach a Linux desktop as they are.
- Fixed: in a very small window the whole picture is seen, its lower part is no longer cut off.
- Fixed: the tabs of a terminal lay over the bar above them and hid it.
- Fixed: "Own window" left the page without noticing when the window was closed again.
- Changed: on a computer a session has one flat bar with a sign and a word for Connection, Keys, Screen (a terminal: Terminal), Sound, Files and Clipboard, each with its menu; the name of the machine opens the list to switch. The numbers of the line stand at the right (right click: numbers or signs only). The bar narrows step by step. Clipboard, files and vault open as menus under their word.
- Changed: the start page shows the machine you used last large with its last picture and "Continue", the others beside it; "+" asks for name, address and kind only. The list and tiles are still there ("List").
- Added: a small picture of each desktop is kept sealed on the server for the start page and the switch list (never of a terminal). Switch: Settings; off deletes them all, deleting a connection deletes its picture.
- Changed: one machine per window: opening a machine no longer puts it beside others in tabs.
- Changed: a phone shows the picture of a session with no bar at the top. One flat row at the bottom, directly above the keyboard, holds the mark of the machine (switch machine, back to the list), your keys (they scroll) and two buttons: the menu and the keyboard. The menu opens above the row: Connection, Keys, Screen or Terminal, Sound, Files, Clipboard, each with its sign; the sheet closes with a tap on the sign, the dots or the picture. A long press on a key changes the row in place (cross, drag, "+", "Done"), and the row is the same on all your devices.
- Changed: sideways the row stands as a column at the right of the picture.
- Changed: on a phone a message of the session stands directly above the key row, with its button and a cross.
- Added: on a phone a small map while the picture is zoomed, and the numbers of the line over the picture if you switch them on.
- Changed: all keys go to the computer as soon as its session is in front, also reload, search, print, F-keys and "back" (keyboard and mouse buttons 4 and 5). Opened as an installed app also Ctrl+W, Ctrl+T, Ctrl+N and Ctrl+Tab; in full screen also Esc, Alt+Tab and the Windows key. Ctrl+Alt+Shift gives the keys back to the browser until you click into the session, and so does the right Ctrl if you choose it (Keys menu); in full screen the bar at the top edge has them for as long as the mouse is on it.
- Changed: the browser's back button no longer leaves an open session by accident, and in a tab Ctrl+W asks before it closes one.
- Fixed: a letter stayed pressed on the computer when Ctrl was let go before it, and a mouse button when it was let go beside the picture.
- Fixed: the microphone works in the tabs. The page around the session forbade it, so the browser refused it in every session opened from the list. While it is on, the bar says so with a button that ends it; after a short break of the line it goes on by itself, and it ends when nobody has seen the page for ten minutes. A refusal says in one line where to allow it.
- Fixed: on a phone the sign of the microphone no longer pushes the menu off the screen.
- Improved: the sound of a computer no longer crackles every now and then and keeps its pitch; your voice reaches the computer without a hiss.
- Fixed: the setting "Pass the picture through" works with a Linux desktop (xrdp with H.264, on Debian 13 from the backports): before, Remote gave up at the first picture of the sign-in window and used its own encoder without saying so. It stays on when a session is taken back after a break.
- Improved: with a graphics card in the server a small change on the screen costs the browser half as many pictures.
- Fixed: copy and paste between this device and the computer: the newest copy wins on both sides, what you copied elsewhere is never written over by an older copy of the computer, and text arrives although you change the window right after Ctrl+C.
- Added: folders can be pasted with Ctrl+V, not only dropped.
- Added: a small helper for Linux desktops (`tools/linux-desktop`), so pictures can be copied and pasted in both directions there.
- Changed: while you move or pull the window only the picture is scaled; the computer gets a new resolution when the window has stood still for a moment, and none at all when its size is the same, also on another monitor.
- Changed: a phone starts as a touchpad: your finger moves the pointer, the zoomed picture follows it. Direct tapping is one choice away (touch mode).
- Fixed: computers of your JulOS list are always allowed, also when they lie in the server's own network and get another address after a restart (before, every connection to such a computer was then refused). For a connection you typed yourself an administrator gets the button "Allow this computer"; the setting takes names now. The server itself and its database stay closed.
- Added: in the JulOS desktop a terminal stands in the taskbar and has its bar in the title bar, like a picture session.
- Added: the programs of the computer in the bar under the picture: the list of a program's windows with a close button each (rest the mouse on it or click), close with the middle button, a menu on the right button, and pinned programs that stand first, start with a click and can be dragged into your order.
- Added: the start page switches between a list and tiles (kept on each device). Every machine has a mark with its own colour, a label of two characters and a sign for terminal or desktop; colour and label can be chosen in the form of the connection, under "Look and place".
- Added: open computers stand side by side in tabs, at the top or the left. Switching takes no time, every computer stays connected; one in the back pauses its picture and is silent, a terminal goes on. On a phone the name in the bar leads to the others.
- Fixed: sound is on after connecting and after a broken line, unless you switched it off; the microphone can be switched on again.
- Fixed: Ctrl+V keeps what you copied on the remote computer (formatting, files, pictures), waits until the computer has the new text, pastes cells of Excel and Word as text and files at once. A held Ctrl stays held. Accents and AltGr characters arrive whole.
- Fixed: on a phone the keyboard no longer covers the keys, opens again after the back gesture, leaves more room for the picture, and Ctrl or Alt is let go after the next key; with the keyboard open the picture can be moved by hand.
- Changed: your own session comes back without a question after a reload or a switch, and at once when you unlock the phone or open the laptop.

- Improved: a terminal in tmux now tries for ten minutes to come back after a break, and at once when you return to the page or the network is back ("Reconnect now" skips the wait). A new tab takes the number of a closed one, and so finds that session again where it still runs.
- Fixed: on a phone, swiping, corrections, umlauts and dictation in the terminal arrive once and complete.
- Changed: one click or tap on a connection opens it; editing is in the menu of its row. The last used connections (up to four) stand first.
- Changed: "Start a program" shows all programs of the computer, with a search field when there are many.
- Added: Remote offers what fits. A right click (a long press on a phone) in a terminal shows a menu for what is there: download or copy a file to another server, open a web address, paste a marked text into another terminal; on a phone the key row follows the program in front (terminal, writing, browser, files); a password question is noticed again after a wrong password, and what you paste there never enters the clipboard history.
- Changed: the vault has one simpler view on phone and computer: the entries for this computer first, one unfolded with large buttons (password, user, 2FA code, copy, more), a PIN pad when locked and a lock button on top; when a password is asked for, one suggestion floats over the picture instead of the row of pills.
- Added: files of a terminal in one or two lists (two servers side by side on a computer): copy from server to server by dragging or from the menu of a row, drop files and folders of your computer in, drag a file out to the desktop (Chromium); a large sign says where it goes before you let go, and a list at the bottom shows how far it is. A taken name is asked about (replace, keep both, skip), also when a file goes up through the terminal.
- Changed: the clipboard, the files of a terminal and the vault open in one place: a panel beside the picture on a computer (it stays open while you work), a sheet from below on a phone with five buttons under the keys (paste, clips, files, vault, keyboard).
- Added: the clipboard keeps the last texts, pictures and files you copied, from all computers, with a preview; one press pastes them. It lives until Remote is closed, and passwords from your vault never enter it. Texts and commands you pin are kept, encrypted, and are on all your devices.
- Changed: putting a file on a computer no longer asks you to confirm that it is you; a file that would be overwritten is still asked about.
- Added: VNC to a Mac (its built-in Screen Sharing) signs in with the name and password of the Mac user. The line is not encrypted: use it at home or over a VPN.
- Fixed: the fields and buttons of the sign-in, the certificate question and "Reconnect" answer to a tap and a click; the picture below took them.
- Fixed: when the line breaks (another app in front on the phone, a change from Wi-Fi to mobile), the session comes back by itself, without signing in again.
- Improved: after a zoom the part you look at becomes sharp first, and a still picture gets more of the line for it.
- Fixed: on a phone the zoom buttons enlarge the picture of a machine that keeps its size (a Mac, some VNC servers); they only made it less sharp.
- Fixed: the whole picture of a machine that keeps its size is shown; its lower edge (the Dock of a Mac) was cut off in a wide window. A connection without an agent has no empty strip below the picture.
- Changed: "Fastest response" now also asks an RDP computer for fewer colours (16 bit). The colours change with the next connection, not in a running or kept session.
- Changed: your own keys (the key rows on a phone, your combinations and actions) are the same on all your devices. Touch settings stay per device.
- Changed: VNC sessions can use the Tight encoding, which many VNC servers prefer; a slow line carries less data.
- Changed: a remote screen that is much larger than what you see and cannot change its own size (a Mac, many VNC servers, a fixed resolution) is made smaller on the server: faster and readable on a phone; zooming in brings the detail back. A screen too large for the video encoder now opens instead of failing.
- Added: Remote works without JulOS. Your connections and their logins are kept encrypted in the app itself. With JulOS connected, its machines and connections are added to the same list and new ones are saved there; if JulOS does not answer, your own connections still open.
- Changed: a session has one bar: its name with your open sessions, the windows of the machine with their number, keys, view, clipboard, sound and more. On a phone the bar at the top has back, the name, the windows and more; the keys stay at the bottom.
- Changed: zooming into the picture with two fingers is on from the start on phones and tablets (it was a setting that was off). It can be switched off in the touch settings.
- Fixed: a terminal no longer stays black when the browser measures the screen differently from its pixel ratio.
- Added: in the JulOS desktop the bar of a session stands in the title bar of its window, and the taskbar can show the programs of the machine (needs a JulOS that supports it).
- Fixed: a VNC session could end by itself after a while with "bad server data": the last bytes of a packed piece of the picture were sometimes lost.

## 0.3.0 (2026-12-14)

- Changed: the session and the terminal fill the window with the shared full-window style of the base (base 2.0.1-dev.14); nothing changes in how they look.
- Fixed: a terminal now remembers the identity key of a computer on the first connect (it asked again every time), so "Files on the computer" opens and an accepted new key is kept too.
- Added: files of an SSH connection: the menu has "Files on the computer", a panel that lists a folder over SFTP (up, down), downloads a file (with Range, so a browser can resume) and a folder as a ZIP that is streamed while it is read; nothing is stored on this server and nothing is written on the target. Only your own connection and only the host key saved for it (open the terminal once first); a path is relative to what SFTP shows. Every download is written to the audit log with its direction, the connection, the number of files and the bytes, never a name or content.
- Added: tabs and split panes in the terminal: several shells of the same connection in one page (new tab, close, switch; Ctrl+Shift+T, Ctrl+Tab and the other keys of the terminal work; the View menu has New tab, Split right, Split down, Close pane). Every pane is its own shell with its own ticket, socket and tmux session, and counts against the sessions-per-person setting. A phone has tabs in a compact row and no splits. A tab number (its tmux session on the target) is used once per page life, so a new tab never reattaches to a closed one.
- Added: a terminal that runs in tmux ("keeps running") attaches itself again after the connection drops, with a short notice in the top band and up to five tries with growing pauses; then the Reconnect button shows. A connection that asks for its login each time is not reattached silently.
- Added: the terminal menu has Copy and Paste as rows (View menu on a computer, the sheet on a phone); Copy is greyed without a selection.
- Security: no session (RDP, VNC or SSH, saved or not) can reach the server itself or its own networks (its database, the Docker and proxy networks) any more; machines of the LAN stay reachable by name or number. Such an address ends the session with the text "This address belongs to the server itself or its own networks. An administrator can allow it in the settings."
- Added: the setting "Networks allowed although they are the server's own" on the Remote access settings page (administrators only): one network or address per line, every wrong line is named; its hint says what it risks. The server's own addresses and the loopback can never be allowed.
- Added: a picture session can be opened in its own browser window ("Open in its own window" in the connection menu of a computer); the first page lets go of the session and the window takes it over without signing in again. "Pin back" (or closing the window) hands it back to the first page.
- Added: "Check sound and microphone" and "Check the clipboard" in the session menu (computer and phone): a small sheet that says in words what works (the machine's channels, what the browser allowed, what went each way and when, the last problem). It shows counts and times, never the content.
- Added: the connection menu of a session lists your own actions (texts, shortcuts, page actions from the key editor), each kept for the whole device or for one connection, with "New action" and "Edit actions".
- Added: the phone's menu has a switch "Open the keyboard on a text field", the keyboard type (with images and suggestions, with suggestions, without suggestions), display size steps (60 to 160 %), the performance line, and the microphone; while the microphone is on, a small "Microphone on" button in the info line ends it.
- Added: when a session to a connection is still kept on the server (after a reload, or opened on another device), the page asks "Take back" or "Start new" before it opens a new one; one that is open on another device is taken only after that yes.
- Added: "Another session to this target" in the connection menu (computer) and the menu sheet (phone) opens the same connection in a new tab as a second session; when the per-person limit of sessions is reached the new tab says so.
- Added: in full screen a session passes Esc, Alt, the Windows key, Ctrl+W/T/N, F4 and F5 to the machine (Chrome and Edge, over https); it says so once, and other browsers get a hint that they keep these keys. Holding Esc still leaves full screen.
- Added: what the remote machine copies shows in the clip sheet: a picture (view, save, copy) and files with download, a folder or the whole selection as a ZIP, progress and cancel; an offer the browser refuses for want of a tap is offered again at the next tap or key and again after a reconnect.
- Added: "send folder" in the clip sheet (a folder picker, also on a phone) with the relative paths kept; progress and cancel; too many files, too large, or a bad path is refused in words before anything is sent.
- Added: photos: an auto-paste switch (kept per device) and a "paste image" key; a single picture sent with the switch on is pasted on the machine at once.
- Changed: uploading a file through a terminal asks for the base's second step (confirm it is you; valid five minutes) before it starts, checked on the server for every upload.
- Added: every transfer of files or pictures, either way, writes one line to the account's security history (direction, connection, number of files, bytes, result; never a name or content).
- Added: quick connect (a link on the connection list): type kind, address, port, user and password and connect once without saving; the login stays in the server's memory for four hours of no use (never in the vault), the session page works as for a saved connection but has no link to change it. Like every session it needs the JulOS connection.
- Added: a terminal connection has "New Claude connection" and "New Codex connection" in its row menu (and on its page): the new-connection form comes filled in from it (machine, address, port, user, working folder, the program, the name "name · Claude"); the stored login is not copied.
- Added: connections can be put in order by hand: an optional place in the form, and "Move up" / "Move down" in the row menu of the list; the list sorts by place, then name.
- Added: a connection can be put in a folder (an optional text, at most 60 characters, with the existing folders to pick from); when any connection has a folder the list is grouped by folder and shows the machine in the second line of a row.
- Added: a connection can have an icon of its own (one of 16 from the base icon set); the list shows it before the name, and the kind's icon when none is chosen.
- Changed: the picture and terminal session pages switch between the computer's and the phone's bands when the width crosses 600 px or the device is turned, without a reload and without dropping the connection (the same phone test as the vault).
- Added: the log at start says which encoder the pictures get (the setting, software H.264, the graphics card), and `dotnet Remote.dll diag encoders` prints the full encoder report and exits, without starting the web app or needing the database.
- Changed: an RDP computer that does not sign in before the session and shows a certificate Remote has not seen is no longer connected without the password: Remote stops before sending it, shows the certificate's fingerprint and asks once "Trust and sign in"; after that the certificate is remembered and the stored password goes out (decision 29). A changed certificate still asks as before.
- Changed: the session pages draw all their icons from the base's icon sprite (keyboard, terminal, volume, clipboard and zoom came with base 2.0.1-dev.4); the app's own icon drawings are gone.
- Fixed: an SSH upload that is cancelled (cancel, session end) no longer leaves its hidden `.part` file on the server; it is removed over a short new connection that trusts the same host key.
- Changed: each person's shared drive is now their own subfolder of the drive folder (named by their account id, created on first use); sessions no longer see the whole folder or other people's files.
- Changed: a VNC server that offers both encryption (VeNCrypt) and the old password method is now connected with encryption, and the certificate is asked about on first use; when its encryption has no certificate, Remote reconnects once with the old password method.
- Fixed: a browser that sent an impossible picture acknowledgement could freeze a session and lock a processor core of the server for good; such a number is now ignored.
- Fixed: a remote machine that sent mouse pointers or clipboard pictures in a flood could fill the server's memory while a slow browser was watching; only the newest pointer and the newest clipboard text and picture are held now.
- Fixed: after the picture path fell back to the own encoder, the reconnect no longer accepts a different certificate of the target as if it were the first; it is checked against the one just saved.
- Fixed: opening a waiting session from two places at once no longer leaves the second one stuck on "connecting"; the newest one wins and the other is told the session was taken.
- Fixed: the free disk space is checked for every file of a clipboard upload, not only for the first one.
- Fixed: the text for a too large clipboard picture names the real limit (32 MB, it said 14 MB).
- Fixed: a clipboard download that the browser never fetched is closed after 30 seconds, so the next download is possible at once.
- Fixed: a large download from the clipboard of the remote machine no longer holds a database connection while it runs, so several downloads at once cannot make the other pages wait.
- Fixed: an answer of JulOS in an unexpected shape now gives the usual "JulOS answered badly" message instead of an error page.
- Fixed: the open vault belongs to the person signed in to Remote. Someone else who signs in in the same browser no longer gets the first person's vault entries, e-mail, token or saved copy.
- Fixed: an address entry written as a regular expression can no longer freeze the session page; more kinds of heavy patterns (for example ten `.*` in a row, or an optional part repeated many times) are refused and the entry simply does not match.
- Fixed: the PIN of the vault allows one try at a time, so pressing Enter again while a check runs no longer gives extra guesses, and a used-up PIN is never checked again.
- Fixed: locking the vault now also removes the shown 2FA code and its copy button, and drops a half-done sign-in that waits for a code.
- Fixed: the PIN fields in the device settings are marked so that browsers and password managers do not offer to save the PIN.
- Fixed: the notice that a program or work folder is missing on the machine now names it (it was blank).
- Fixed: a click on a taskbar icon no longer does nothing when the remote machine reports a window with an odd name.
- Fixed: the Windows menu closes at once when you click it again, and a double click can no longer leave it open.
- Fixed: cancelling a file upload to a terminal, sending a file that is too large or too short, or closing the page during an upload now ends the upload at once; before, it kept a connection to the target and a thread of the server blocked until the server restarted.
- Fixed: only one file at a time goes up in a terminal; a browser can no longer start many uploads on one connection.
- Fixed: a terminal tab left in the background is no longer closed after a few seconds of silence; it gets the same longer grace as a picture session.
- Fixed: when a desktop server answers with a plain secure connection although a sign-in before the session was offered, the password is no longer handed over on a first connection to that server; the server shows its own sign-in instead.
- Fixed: a desktop connection that gets no answer at all now ends after a minute instead of waiting without end.
- Fixed: a desktop server can no longer start the session before it has told its capabilities; the connection fails with a clear message.
- Fixed: a user name written as `DOMAIN\` without a user is refused in the form, and a session with such a name asks for the sign-in instead of failing with a confusing message.
- Fixed: a read-only shared folder can no longer be made to create files or folders by an unusual request from the server.
- Fixed: a desktop server can no longer fill the memory with oversized requests for the shared folder.
- Fixed: a graphics message that claims a large size but carries almost nothing no longer takes memory.
- Fixed: a VNC server that switches the desktop size back and forth can no longer make Remote allocate hundreds of megabytes each time; the picture buffers are reused.
- Fixed: a damaged picture update from a VNC server (an over-long run in a ZRLE tile) ends the session with the usual "sent something Remote does not understand" message instead of an unexpected error.
- Fixed: a damaged or cut-off clipboard message from a VNC server now only loses that one text; the session goes on.

## 0.2.2 (2026-12-13)

- Changed: base 2.0.0 (the released version; small fixes to charts, card titles and the dot in a table row's line).
- Fixed: when a terminal closes, a reply that is still being sent (for example the answer to a file upload) is finished first, so the connection ends cleanly instead of being torn down.

## 0.2.1 (2026-12-13)

- Changed: the README is a product page with pictures (made by `dev/screenshots.sh`, which takes them with the dev host because the connections live in the vault).

## 0.2.0 (2026-12-13)

- Changed: base 2.0.0-dev.72. Deleting a connection opens a small dialog over the list or the edit page that names the connection (without script it is the page); it stays final, there is no bin. The settings are one page in the app's own menu, the sessions' installation settings sit under Administration. "New connection" stands in the head on a computer.
- Added: inside the JulOS desk, "Open" of a connection opens the session in a window of its own (the taskbar lists the sessions); the window is named like the connection, a terminal adds its shell title, and its name menu has no "Back to the connections". Closing the window ends the session as before.
- Changed: the desktop session's top band is back to what the old remote of JulOS 0.37 had, in one row of 34 px: the connection menu (Reconnect, Full screen, Password from the vault, Back to the connections, Disconnect), Keys (Esc, Tab, Shift+Tab, Win, Ctrl+Alt+Del, hold keys Ctrl/Alt/Shift/Win that show off, once or locked, arrows, Enter, Backspace, Del, Home, End, PgUp, PgDn, F1-F12), Combos (your saved combinations, New, Edit, Reset; the same keys as the phone's key editor), View (zoom with 75 to 200 %, Fit to window, Resolution, Frame rate, Speed over looks, a performance line), Windows (with an agent), Sound (on or off, volume 100 to 0 %, microphone), the clipboard and the info. The terminal has the same band with its own keys, its combinations (Ctrl+C, D, Z, L, R, Ctrl+Shift+T) and View with the font size and Search.
- Changed: the phone's menu sheet lists Reconnect, Full screen, Sound, Volume, Speed over looks, Resolution, Frame rate, Touch mode, Touch settings, Keyboard (the picture moves or the resolution follows when the keyboard opens), Password from the vault and Disconnect, without section labels; the terminal's sheet has the font, Search and Open address.
- Added: sound, resolution and speed over looks are fields of the connection form again (new and change). They are the same stored values the session menu changes, so a change in the session shows in the form next time.
- Changed: the terminal session has the same frame as the desktop session: the same top band (connection menu with Reconnect, Full screen, font size, Search, Open address (the last https address on screen, for the sign-in of Claude Code and Codex), password from the vault and Disconnect; the clipboard button; the dot and the latency), the same bottom band (on a phone the same key row and ⋮ sheet, with Esc, Ctrl, Tab, the arrows and More keys; on a computer the window taskbar when the machine has an agent) and the same message line. The old terminal toolbar and its own key bar are gone; a notice about a copy or a font size now shows in the message line instead of over the terminal.
- Changed: a new connection is one form. The kind (Desktop RDP, Desktop VNC, Terminal SSH) is its first field, RDP is preselected and `?kind=` chooses another; the fields below change in place, and without script every group shows with its kind named. The page that only held the choice is gone. The server rejects a field of another kind.
- Changed: the connection form keeps only what is needed before connecting (see the next version of this line above: sound, speed and resolution are fields again). Sound, speed over looks and resolution are set in the session's menu and kept in the connection (every device sees them); the frame rate is set there too and kept on this device. A setting that needs a reconnect says so and offers it. Stored values stay valid.
- Changed: base 2.0.0-dev.70 (the phone's frame: four places and More, Sign out in the menu).
- Changed: the picture session has a top band, the picture and a bottom band, and nothing lasting lies over the picture. It shows the connection (dot, frames per second, reaction time, data rate) and, with an agent, the machine's CPU, memory and disk load; a taskbar below the picture on a computer, icon chips and one row of keys on a phone, and one clipboard sheet (text both ways, photo, file).
- Added: the image is published as `ghcr.io/juloc/remote` on every version tag (dev tags too), and `store/install.json` lets the docker app's store install the app.

## 0.1.0

- Made from base 2.0.0-dev.27 with `new-app.sh`.
