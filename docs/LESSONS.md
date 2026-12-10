# Lessons

What went wrong in this app, so it happens once (DOC-06). Three lines each: what happened, why, what prevents it now. Read this and `base/LESSONS.md` before work. Nothing private (SEC-06).

## 2026-12-10: image built from an old checkout
- **What happened:** an image tagged `dev-adbe272` was built from a local checkout that still stood at an older commit, so the deployed app lacked the new behaviour.
- **Why:** `git fetch` updated `origin/dev`, but the working tree was never pulled; the tag was taken from the brief, not from `git rev-parse`.
- **What prevents it now:** before a build, `git pull --ff-only` and take the tag from `git rev-parse --short HEAD`; check the running app shows the new behaviour.
