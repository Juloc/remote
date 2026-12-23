#!/usr/bin/env python3
"""Pictures and folders in the clipboard of a Linux desktop reached over RDP (xrdp).

xrdp passes a picture on only as image/bmp, and gives one that comes from outside only as image/bmp. Browsers, screenshot tools and most programs offer and ask for image/png only, so a picture never arrives.
This helper runs in the desktop session and offers every copied picture as both. It keeps everything else that was offered with the picture (the HTML of a web page) and never touches text.
xrdp refuses folders. For copied folders the helper adds a second offer, a ZIP file, which is what xrdp takes; a file manager still sees the folder itself. The ZIP is written only when it is asked for, into the cache folder
of the person, and is gone with the next one. The helper talks to nobody. Needs python3-gi and GTK 3, which an Xfce, GNOME or Cinnamon desktop has.

Start it with the session: put remote-clip.desktop into ~/.config/autostart (see README.md beside this file).
"""
import ctypes
import os
import shutil
import sys
import zipfile
from urllib.parse import quote, unquote, urlparse

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
gi.require_version("GdkPixbuf", "2.0")
from gi.repository import Gdk, GdkPixbuf, GLib, Gtk  # noqa: E402

MARK = "application/x-remote-clip"  # what we put there ourselves
PICTURES = ("image/png", "image/bmp", "image/x-bmp", "image/x-MS-bmp", "image/tiff", "image/jpeg", "image/webp", "image/gif")
TEXT = ("UTF8_STRING", "STRING", "TEXT", "text/plain", "text/plain;charset=utf-8")
FILES = ("text/uri-list", "x-special/gnome-copied-files", "application/x-kde-cutselection")
GNOME = "x-special/gnome-copied-files"
LARGEST = 60 * 1000 * 1000  # pixels
LARGEST_FOLDER, MOST_FILES = 500 * 1000 * 1000, 5000  # more is not packed: the session would stand still meanwhile
CACHE = os.path.join(os.environ.get("XDG_CACHE_HOME") or os.path.expanduser("~/.cache"), "remote-clip")

_gtk = ctypes.CDLL("libgtk-3.so.0")
_gdk = ctypes.CDLL("libgdk-3.so.0")


class _Target(ctypes.Structure):
    _fields_ = [("target", ctypes.c_char_p), ("flags", ctypes.c_uint), ("info", ctypes.c_uint)]


_Get = ctypes.CFUNCTYPE(None, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_uint, ctypes.c_void_p)
_Clear = ctypes.CFUNCTYPE(None, ctypes.c_void_p, ctypes.c_void_p)
_gdk.gdk_atom_intern.restype = ctypes.c_void_p
_gdk.gdk_atom_intern.argtypes = [ctypes.c_char_p, ctypes.c_int]
_gtk.gtk_clipboard_set_with_data.restype = ctypes.c_int
_gtk.gtk_clipboard_set_with_data.argtypes = [ctypes.c_void_p, ctypes.POINTER(_Target), ctypes.c_uint, _Get, _Clear, ctypes.c_void_p]
_gtk.gtk_selection_data_set.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_int]


def wants(targets):
    """The picture to read when this clipboard holds one that lacks PNG or BMP; None: leave it alone (pure, see test)."""
    names = set(targets)
    if MARK in names or names & set(TEXT) or names & set(FILES):
        return None
    found = [t for t in PICTURES if t in names]
    if not found or ("image/png" in names and "image/bmp" in names):
        return None
    return found[0]


def copied(data):
    """The paths of a file manager's copy; [] for a cut (it is to be moved, not packed) or when no folder is among them."""
    lines = data.decode("utf-8", "replace").split("\n")
    if not lines or lines[0].strip() != "copy":
        return []
    paths = [unquote(urlparse(x.strip()).path) for x in lines[1:] if x.strip().startswith("file:///")]
    return paths if any(os.path.isdir(p) for p in paths) else []


def small(folder):
    size = count = 0
    for here, _dirs, files in os.walk(folder):
        for f in files:
            count += 1
            try:
                size += os.lstat(os.path.join(here, f)).st_size
            except OSError:
                pass
            if size > LARGEST_FOLDER or count > MOST_FILES:
                return False
    return True


def packed(paths):
    """The same list with every folder as a ZIP file beside it in the cache (links are not followed)."""
    shutil.rmtree(CACHE, ignore_errors=True)
    os.makedirs(CACHE, mode=0o700)
    out = []
    for i, path in enumerate(paths):
        if not os.path.isdir(path):
            out.append(path)
            continue
        if not small(path):
            continue
        name = os.path.basename(path.rstrip("/")) or "folder"
        os.mkdir(os.path.join(CACHE, str(i)))
        target = os.path.join(CACHE, str(i), name + ".zip")
        with zipfile.ZipFile(target, "w", zipfile.ZIP_STORED, strict_timestamps=False) as z:
            for here, dirs, files in os.walk(path):
                inside = os.path.join(name, os.path.relpath(here, path)) if here != path else name
                if not files and not dirs:
                    z.writestr(inside + "/", b"")
                for f in files:
                    full = os.path.join(here, f)
                    if os.path.isfile(full) and not os.path.islink(full):
                        try:
                            z.write(full, os.path.join(inside, f))
                        except OSError:
                            pass  # not readable: the rest goes
        out.append(target)
    return out


def uri_list(paths):
    return "".join("file://" + quote(p) + "\r\n" for p in paths).encode()


def plain(pixbuf):
    """Without transparency (a BMP for the clipboard has none): on white."""
    if not pixbuf.get_has_alpha():
        return pixbuf
    return pixbuf.composite_color_simple(pixbuf.get_width(), pixbuf.get_height(), GdkPixbuf.InterpType.NEAREST, 255, 64, 0xFFFFFF, 0xFFFFFF)


def bmp(pixbuf):
    """A 24 bit BMP, rows from the bottom, as every program reads it."""
    p = plain(pixbuf)
    w, h, stride, n, px = p.get_width(), p.get_height(), p.get_rowstride(), p.get_n_channels(), p.get_pixels()
    pad = b"\0" * (-w * 3 % 4)
    rows = []
    for y in range(h - 1, -1, -1):
        row = px[y * stride:y * stride + w * n]
        out = bytearray(w * 3)
        out[0::3], out[1::3], out[2::3] = row[2::n], row[1::n], row[0::n]
        rows.append(bytes(out) + pad)
    data = b"".join(rows)
    head = b"BM" + (54 + len(data)).to_bytes(4, "little") + b"\0\0\0\0" + (54).to_bytes(4, "little")
    info = (40).to_bytes(4, "little") + w.to_bytes(4, "little") + h.to_bytes(4, "little") + (1).to_bytes(2, "little") + (24).to_bytes(2, "little") + b"\0" * 4 + len(data).to_bytes(4, "little") + (2835).to_bytes(4, "little") * 2 + b"\0" * 8
    return head + info + data


class Helper:
    def __init__(self):
        self.clip = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD)
        self.keep = None  # what we offer lives as long as we own the clipboard
        self.turn = 0
        self.clip.connect("owner-change", self.changed)

    def changed(self, *_):
        self.turn += 1
        GLib.timeout_add(60, self.look, self.turn)  # the owner needs a moment before it answers

    def look(self, turn):
        if turn == self.turn:
            self.clip.request_targets(lambda _c, atoms, *_a: self.targets(turn, [a.name() for a in atoms or []]))
        return False

    def targets(self, turn, names):
        if turn == self.turn and GNOME in names and MARK not in names:
            self.clip.request_contents(Gdk.Atom.intern(GNOME, False), lambda _c, d: self.folders(turn, d.get_data() if d and d.get_length() > 0 else b""))
            return
        kind = wants(names)
        if kind is None or turn != self.turn:
            return
        extra = "text/html" if "text/html" in names else None
        if extra:
            self.clip.request_contents(Gdk.Atom.intern(extra, False), lambda _c, d: self.read(turn, kind, (extra, d.get_data()) if d and d.get_length() > 0 else None))
        else:
            self.read(turn, kind, None)

    def folders(self, turn, data):
        paths = copied(data)
        if turn != self.turn or not paths:
            return
        made = []

        def files():
            if not made:
                try:
                    made.append(uri_list(packed(paths)))
                except OSError as e:
                    print("remote-clip: a folder could not be packed:", e.strerror, file=sys.stderr)
                    made.append(uri_list(paths))
            return made[0]

        self.put({MARK: b"1", GNOME: data, "text/uri-list": files})  # xrdp takes the last of the two it knows

    def read(self, turn, kind, extra):
        self.clip.request_contents(Gdk.Atom.intern(kind, False), lambda _c, d: self.offer(turn, kind, d.get_data() if d and d.get_length() > 0 else b"", extra))

    def offer(self, turn, kind, data, extra):
        if turn != self.turn or not data:
            return
        try:
            loader = GdkPixbuf.PixbufLoader()
            loader.connect("size-prepared", lambda ld, w, h: ld.set_size(1, 1) if w * h > LARGEST else None)
            loader.write(data)
            loader.close()
            picture = loader.get_pixbuf()
            if picture is None or picture.get_width() * picture.get_height() <= 1:
                return
            png = data if kind == "image/png" else bytes(picture.save_to_bufferv("png", [], [])[1])
            self.put({"image/png": png, "image/bmp": data if kind == "image/bmp" else bmp(picture), MARK: b"1", **({extra[0]: extra[1]} if extra else {})})
        except GLib.Error as e:
            print("remote-clip: a picture could not be read:", e.message, file=sys.stderr)

    def put(self, offers):
        names = [n.encode() for n in offers]
        bodies = [b if callable(b) else bytes(b) for b in offers.values()]
        table = (_Target * len(names))(*[_Target(n, 0, i) for i, n in enumerate(names)])

        def get(_c, selection, i, _d):
            body = bodies[i]() if callable(bodies[i]) else bodies[i]
            _gtk.gtk_selection_data_set(selection, _gdk.gdk_atom_intern(names[i], 0), 8, body, len(body))

        calls = (_Get(get), _Clear(lambda _c, _d: None))
        if _gtk.gtk_clipboard_set_with_data(ctypes.c_void_p(hash(self.clip)), table, len(names), calls[0], calls[1], None):
            self.keep = (calls, table, names, bodies)


if __name__ == "__main__":
    Helper()
    Gtk.main()
