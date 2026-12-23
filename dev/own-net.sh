#!/usr/bin/env bash
# DEV ONLY: Remote in a container beside its target in ONE Docker network, with the real rules for targets (decision 24), as on a server where the machine is a container too.
# usage: dev/own-net.sh <network of the target> <target host:port,user,password> <port on 127.0.0.1> <folder for host.json and stop>   (after `dotnet build tests/Remote.Tests`)
# OWN_NET_BIN: another folder with the built tests (a copy, so a build does not change what runs).
# Throwaway values only. Stop: touch <folder>/stop.
set -euo pipefail
cd "$(dirname "$0")/.."
net="$1"; rdp="$2"; port="$3"; dir="$4"; name="own-net-$port"
mkdir -p "$dir"; chmod 777 "$dir"; rm -f "$dir/stop" "$dir/host.json"
trap 'docker rm -f "$name" "$name-db" >/dev/null 2>&1' EXIT
docker rm -f "$name" "$name-db" >/dev/null 2>&1 || true
docker run -d --name "$name-db" --label "agent.chat=${AGENT_CHAT:-dev}" --network "$net" -m 400m --tmpfs /var/lib/postgresql -e POSTGRES_USER=base -e POSTGRES_PASSWORD=test-throwaway -e POSTGRES_DB=base postgres:18 >/dev/null
for _ in $(seq 60); do docker exec "$name-db" pg_isready -U base -h 127.0.0.1 >/dev/null 2>&1 && break; sleep .5; done
docker run --name "$name" --label "agent.chat=${AGENT_CHAT:-dev}" --network "$net" -m 900m -p "127.0.0.1:$port:$port" -v "${OWN_NET_BIN:-$PWD/tests/Remote.Tests/bin/Debug/net10.0}:/t:ro" -v "$dir:/w" -w /t \
  -e DOTNET_RUNNING_IN_CONTAINER=true -e DOTNET_hostBuilder__reloadConfigOnChange=false -e REMOTE_DEV_REALNET=1 -e REMOTE_DEV_BIND=0.0.0.0 -e "REMOTE_DEV_PORT=$port" -e REMOTE_DEV_HOST=/w/host.json -e REMOTE_DEV_STOP=/w/stop -e "REMOTE_DEV_RDP=$rdp" \
  -e "BASE_TEST_DB=Host=$name-db;Database=base;Username=base;Password=test-throwaway" --entrypoint dotnet "${OWN_NET_IMAGE:-ghcr.io/juloc/remote:0.3.0}" /t/Remote.Tests.dll -class Remote.Tests.Dev.VaultShotHost > "$dir/host.log" 2>&1
