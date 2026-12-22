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
