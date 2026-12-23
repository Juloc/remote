# Pictures and folders in the clipboard of a Linux desktop

xrdp passes a copied picture on only as BMP. Most Linux programs offer and ask for PNG only, so without help a picture does not arrive. `remote-clip.py` runs in the desktop session and offers every copied picture as both. xrdp also refuses folders: for a copied folder the script offers a ZIP file beside the folder itself (up to 500 MB, written only when it is fetched, into `~/.cache/remote-clip`). It does not touch text and sends nothing anywhere.

Without the script text and files work, and a folder you send to such a computer arrives as a ZIP file.

On the computer you connect to (Debian and Ubuntu; it needs `python3-gi` and GTK 3, which an Xfce, GNOME or Cinnamon desktop has):

    sudo install -D -m 755 remote-clip.py /opt/remote/remote-clip.py
    sudo install -D -m 644 remote-clip.desktop /etc/xdg/autostart/remote-clip.desktop

Then sign out of the desktop and in again. To remove it, delete the two files.

A computer that already runs the helper of the old JulOS (`julos-clip.py`) can keep it: that one puts only pictures from JulOS into the clipboard and does not see those copied on the computer.
