# A throwaway VNC target for the tests (dev/vnc/test.sh) and for looking at a session by hand: TigerVNC (Xvnc) with a small desktop, a clipboard and
# probes for keys and mouse. Never part of the image; the password comes from the environment and is made up.
FROM debian:trixie-slim
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends tigervnc-standalone-server tigervnc-tools tigervnc-xorg-extension openbox xterm xdotool xclip x11-utils x11-xserver-utils openssl procps busybox \
 && rm -rf /var/lib/apt/lists/*
COPY entrypoint.sh /usr/local/bin/vnc-entrypoint
RUN useradd -m -s /bin/bash tester
USER tester
EXPOSE 5900
ENTRYPOINT ["/usr/local/bin/vnc-entrypoint"]
