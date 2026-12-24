# Lessons

What went wrong in this app, so it happens once (DOC-06). Three lines each: what happened, why, what prevents it now. Read this and `base/LESSONS.md` before work. Nothing private (SEC-06).

## 2026-12-10: image built from an old checkout
- **What happened:** an image tagged `dev-adbe272` was built from a local checkout that still stood at an older commit, so the deployed app lacked the new behaviour.
- **Why:** `git fetch` updated `origin/dev`, but the working tree was never pulled; the tag was taken from the brief, not from `git rev-parse`.
- **What prevents it now:** before a build, `git pull --ff-only` and take the tag from `git rev-parse --short HEAD`; check the running app shows the new behaviour.

## 2026-12-11: a browser function called as a method of another object
- **What happened:** the window bar threw "Illegal invocation" on its first call: `this.timers.clearTimeout(...)` ran the browser's own `clearTimeout` with `this` set to the `timers` object. The node tests passed because they inject their own timers.
- **Why:** the browser's `setTimeout` family only works with `window` as `this`; a test with fake timers never meets that.
- **What prevents it now:** default timers are wrapped in arrow functions (`winbar.js`); a part with injectable timers is looked at once in a real browser (TEST-02), not only in node.

## 2026-12-13: a timer test waited for one sign and checked another
- **What happened:** a clipboard test failed on the busy Linux machine: it waited until the next request was sent, then expected the "refused" event, which the channel raises only after sending.
- **Why:** the wait condition covered only one of the two effects of the timer; on an idle machine the second one always came first by luck.
- **What prevents it now:** a test that waits for a background thread waits for every effect it then checks, not just one of them.

## 2026-12-22: a worktree stood on history that GitHub no longer has
- **What happened:** the first push of a new branch was stopped by the leak check for hits in old commits; the worktree had been cut from a local `main` whose history GitHub had since cleaned.
- **Why:** the worktree started from the local branch, not from `origin`, and nobody fetched first.
- **What prevents it now:** before the first commit in a new worktree, `git fetch` and start from `origin/dev`; a leak hit in a commit that is not yours means the base is stale, so rebase your own commits onto `origin/dev`.

## 2026-12-22: the layer over the picture gave its taps to the picture
- **What happened:** the sign-in fields took no focus and on a phone "Connect" and "Reconnect" did nothing: the mouse and the gestures of the picture listen on the stage, and the overlay lies in the stage.
- **Why:** the overlay was only looked at with the keyboard and with the field that has the focus already; no test and no look tapped a second field.
- **What prevents it now:** the overlay keeps its input (`keepFromStage`), with a test that compares its list with what the mouse and the gestures listen to; a form is looked at by tapping every field and button once.

## 2026-12-22: a broken line never took the session back
- **What happened:** after a short break of the line (another app in front on the phone) the page said "connection lost" and asked for the sign-in again, although the server kept the session for 5 minutes; released so in 0.3.0.
- **Why:** when the session page was moved, the call that marks a session as really there (`resume.confirm()`) was left behind; the logic had its tests, the page that uses it had none, and nobody broke the line of a picture session by hand.
- **What prevents it now:** `resume-wiring.test.mjs` checks the calls in the page; a move of a page is looked at with a broken line too (end the socket, wait, look), not only with a good one.

## 2026-12-23: a side-by-side look at yesterday's build
- **What happened:** the "new" version looked at beside JulOS 0.37 was the build of the night before; a question that no longer exists gave it away.
- **Why:** `devq dotnet build` may run on the other computer (its remote lane), so the local `bin/` stayed old while the build said "0 errors".
- **What prevents it now:** a build that is to be run here goes through a script (`devq bash build.sh`), which stays local; the time of the DLL is printed before the look.

## 2026-12-23: a merge with a conflict, committed by a script
- **What happened:** the marks of a conflict in `CHANGELOG.md` were committed and pushed (the code was not affected; put right in the next commit).
- **Why:** `git merge ... | tail` hid the exit code and the next lines of the script did `git add -A; git commit`.
- **What prevents it now:** a merge stands alone in its command, and `git diff --check` / `git ls-files -u` is looked at before the next commit.

## 2026-12-23: the live app refused a machine, and no test could see it
- **What happened:** after a restart of the server Remote answered "own network" for a machine that had worked before, while every test and every look here were fine.
- **Why:** the machine is a container in a network the app shares; the allowed exception was its address, and a restart gives a container another one. The dev host of the looks swaps this very rule (`TestNetwork.Loose`), so what differs live was never looked at.
- **What prevents it now:** machines of the JulOS list are allowed, others by name, looked up for each connection; a candidate goes out only after it has connected FROM the server it will run on.

## 2026-12-23: real addresses in a test
- **What happened:** a test for this fix held a real container name and real network addresses; the push was stopped before anything left the machine.
- **Why:** the values were copied from the log that showed the fault.
- **What prevents it now:** examples only from 192.0.2.x, 198.51.100.x, 203.0.113.x and example.com, also in a hurry; the fault is described, not pasted.

## 2026-12-23: two switches that did nothing, and nobody noticed
- **What happened:** the microphone was "built" but refused in every session opened from the list, and "Pass the picture through" silently used the own encoder with every xrdp. Both had green tests.
- **Why:** the microphone was looked at on the session page alone, not in the frame of the tabs, which people use; the fall-back of the picture is meant to be silent, and the test server sent something no real server sends first.
- **What prevents it now:** a feature is looked at on the way a person takes (from the list), with the proof at the other end (the tone recorded on the machine, the name of the encoder in the performance line).

## 2026-12-23: the measuring tool toggled twice
- **What happened:** the window that changes its colour on a click counted every click twice, so the times to the changed picture had a tail of 300 ms that was not there.
- **Why:** a GTK handler that does not return True is called again.
- **What prevents it now:** before a measurement the tool itself is counted: four clicks, four changes.

## 2026-12-23: the graphics card "worked" in the diagnosis and never in a session
- **What happened:** HEVC on Intel's low-power encoder failed at every picture after the first, which switched off the whole card, H.264 too. With that put right all calls succeeded, but the decoded picture was wrong (grey blocks, 8 to 28 dB).
- **Why:** the driver says in its attributes what it demands (`VAConfigAttribPredictionDirection`: no P pictures; `VAConfigAttribEncHEVCFeatures`: AMP always on), and nobody asked; the test picture was one black key frame, and "OK" meant only that bytes came out.
- **What prevents it now:** the attributes are read, the test codes a key frame and a picture after it, a failure counts for one codec only; a change to an encoder is checked by decoding its stream with another decoder and comparing it with the source.

## 2026-12-24: a red test was a real fault, not a slow runner
- **What happened:** the test of a file copied on the machine ran into its 20 s twice on GitHub and never here. In the app such a download would have stood still and given up after 30 s.
- **Why:** the channel's queue (`Outbox.Flush`) said "nobody is sending" with a volatile write and then looked at the queue again; the processor may do these two in the other order, so two threads could each leave the message to the other.
- **What prevents it now:** a full fence at that place and an endurance test of the queue. A flag that is written and then followed by a look at something another thread writes needs `Interlocked`, never `Volatile`; and a test that is red once in ten runs is read before it is run again.
