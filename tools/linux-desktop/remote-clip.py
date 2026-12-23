#!/usr/bin/env python3
"""Pictures in the clipboard of a Linux desktop reached over RDP (xrdp), both ways.

xrdp passes a picture on only as image/bmp, and gives one that comes from outside only as image/bmp. Browsers, screenshot tools and most programs offer and ask for image/png only, so a picture never arrives.
This helper runs in the desktop session and offers every copied picture as both. It keeps everything else that was offered with the picture (the HTML of a web page), never touches text or files, talks to nobody and
writes nothing to disk. Needs python3-gi and GTK 3, which an Xfce, GNOME or Cinnamon desktop has.

Start it with the session: put remote-clip.desktop into ~/.config/autostart (see README.md beside this file).
"""
import ctypes
import sys

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
gi.require_version("GdkPixbuf", "2.0")
from gi.repository import Gdk, GdkPixbuf, GLib, Gtk  # noqa: E402

MARK = "application/x-remote-clip"  # what we put there ourselves
PICTURES = ("image/png", "image/bmp", "image/x-bmp", "image/x-MS-bmp", "image/tiff", "image/jpeg", "image/webp", "image/gif")
TEXT = ("UTF8_STRING", "STRING", "TEXT", "text/plain", "text/plain;charset=utf-8")
FILES = ("text/uri-list", "x-special/gnome-copied-files", "application/x-kde-cutselection")
LARGEST = 60 * 1000 * 1000  # pixels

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
        kind = wants(names)
        if kind is None or turn != self.turn:
            return
        extra = "text/html" if "text/html" in names else None
        if extra:
            self.clip.request_contents(Gdk.Atom.intern(extra, False), lambda _c, d: self.read(turn, kind, (extra, d.get_data()) if d and d.get_length() > 0 else None))
        else:
            self.read(turn, kind, None)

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
        bodies = [bytes(b) for b in offers.values()]
        table = (_Target * len(names))(*[_Target(n, 0, i) for i, n in enumerate(names)])

        def get(_c, selection, i, _d):
            _gtk.gtk_selection_data_set(selection, _gdk.gdk_atom_intern(names[i], 0), 8, bodies[i], len(bodies[i]))

        calls = (_Get(get), _Clear(lambda _c, _d: None))
        if _gtk.gtk_clipboard_set_with_data(ctypes.c_void_p(hash(self.clip)), table, len(names), calls[0], calls[1], None):
            self.keep = (calls, table, names, bodies)


if __name__ == "__main__":
    Helper()
    Gtk.main()
