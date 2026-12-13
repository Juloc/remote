# The shared drive

What it does: a connection can show one folder of this server as a drive (the person's own subfolder of the shared root, see below) in the remote session (RDPDR, `Integrations/Display/Rdp/Drive/`). The session sees one drive with the name `REMOTE` (1 to 7 letters, digits or `_`).

The limits:

- The folder is one installation setting, `remote.drive_root` (an absolute path, not `/`; empty means no sharing). A request never names a folder. A connection only chooses whether to share (`DriveShare`) and whether the drive may be written (`DriveWrite`); read-only is the default. Open sessions keep what they began with.
- Each person gets their own subfolder (decision 25): the setting is the root, and a session sees only `<root>/<id of the person>`, never the root and never another person's folder. The name is the person's stable id (never the display name), only ASCII letters, digits and `-`, at most 64 characters; any other id gets no drive. The folder is created on first use with owner-only rights (0700); a symlink or a file at its place is refused, never followed.
- `DriveJail` turns every path the remote machine sends into a path below the folder, or refuses it: relative to the folder only, no `..`, no names that start with a dot (`.env`, `.ssh`), no symlinks, no names that become forbidden after Unicode normalization, names up to 255 bytes, at most 32 levels. A name is never cleaned, only accepted or refused. On open, `JailFs` checks again on the opened descriptor (`openat2` with `RESOLVE_BENEATH`), so nothing can be swapped between the check and the open. Linux only. Hardlinks made earlier by someone who can write in the folder are not detected.
- The browser shows the mode (`ro` or `rw`) of a running session; writing, renaming and deleting happen only when the connection allows it.

Decision: the folder comes from the server's settings and not from the connection or the browser, so no person can point the drive at a place the owner of the installation did not choose. Windows needs the `rdpdr` channel for sound as well, so the engine always announces it, with a drive only when sharing is on.
