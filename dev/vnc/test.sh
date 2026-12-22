#!/usr/bin/env bash
# The VNC client against real TigerVNC servers (tests/Remote.Tests/Engine/Vnc/VncTargetTests.cs, skipped without them): one with a password, one with
# VeNCrypt and a certificate, one of 3840 x 2160 that keeps its size. Throwaway containers on 127.0.0.1 only, removed at the end.
# Usage: dev/vnc/test.sh [arguments for the test program; default: the VNC target tests]. Needs Docker and dotnet.
set -euo pipefail
cd "$(dirname "$0")/../.."
id="vnc-test-$$"; image="remote-vnc-target"; password="vnctest1"; clip="remote-clip äöü € 123"
trap 'docker rm -f "$id-plain" "$id-tls" "$id-big" >/dev/null 2>&1 || true' EXIT
docker build -q -t "$image" --label agent.chat=vnc-test dev/vnc >/dev/null
start() { local name="$1"; shift; docker run -d --rm --name "$id-$name" --label agent.chat=vnc-test -p 127.0.0.1::5900 -e VNC_PASSWORD="$password" "$@" "$image" >/dev/null; }
start plain -p 127.0.0.1::8080 -e VNC_CLIPBOARD_TEXT="$clip"
start tls -e VNC_SECURITY=X509Vnc
start big -e VNC_GEOMETRY=3840x2160 -e VNC_RESIZE=0
address() { docker port "$id-$1" 5900/tcp | head -n1; }
for name in plain tls big; do
  a="$(address "$name")"
  for _ in $(seq 60); do (exec 3<>"/dev/tcp/${a%:*}/${a##*:}" && head -c 3 <&3 | grep -q RFB) 2>/dev/null && break; sleep 0.5; done
done
export REMOTE_TEST_VNC_HOST="$(address plain)" REMOTE_TEST_VNC_TLS_HOST="$(address tls)" REMOTE_TEST_VNC_BIG_HOST="$(address big)" REMOTE_TEST_VNC_PASSWORD="$password" REMOTE_TEST_VNC_CLIP="$clip"
export REMOTE_TEST_VNC_PROBE="$(docker port "$id-plain" 8080/tcp | head -n1)"
dotnet build tests/Remote.Tests -v q --nologo
[ $# -gt 0 ] || set -- -class Remote.Tests.Engine.VncTests.VncTargetTests
# A test that waits for ever must not hold the machine: after this time the run ends and names the tests still running (-longRunning).
timeout "${VNC_TEST_SECONDS:-300}" tests/Remote.Tests/bin/Debug/net10.0/Remote.Tests -noColor -diagnostics -longRunning 30 "$@"
