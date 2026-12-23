# From 0.3.0 to 0.4.0-dev.1 and back

The new version changes the database (the base goes from 2.0.1-dev.14 to dev.79: 36 tables become 52). 0.3.0 cannot be started on it again: the way back needs the dump taken before. Nothing here deletes anything; the database of the new version stays under another name.

The commands stand in the folder of the stack; the services are called `remote` (the app) and `db`, as in `store/install.json`. With other names, change them.

## 1. Backup (the app is stopped for it)

```sh
docker compose stop remote
docker compose exec -T db pg_dump -U postgres -Fc postgres > remote-0.3.0.dump
docker compose run --rm --no-deps -T --user 0 --entrypoint tar remote -C /data -cf - . > remote-0.3.0-data.tar
cp compose.yaml compose.yaml.0.3.0
docker compose exec -T db pg_restore --list < remote-0.3.0.dump | tail -n 3
```

Both files must not be empty, and the last command must list entries. The data volume holds the key that opens what is sealed in the database: keep dump and archive together and private.

## 2. The new version

In `compose.yaml`, service `remote`:

```yaml
    image: ghcr.io/juloc/remote:0.4.0-dev.1
    environment:
      BASE_PROXY_TRUSTED: caddy      # the name of the reverse proxy in the shared network; without it the app believes no X-Forwarded header
```

```sh
docker compose pull remote
docker compose up -d remote
docker compose exec -T db psql -U postgres -Atc "select count(*) from users"
```

Then sign in once in a fresh private window, look at the list of connections and open one. Volumes, networks, `/dev/dri` and the group stay as they are.

## 3. The way back

```sh
docker compose stop remote
docker compose exec -T db psql -U postgres -d template1 -c "alter database postgres rename to remote_040" -c "create database postgres template template0"
docker compose exec -T db pg_restore -U postgres -d postgres --clean --if-exists --no-owner < remote-0.3.0.dump
cp compose.yaml.0.3.0 compose.yaml
docker compose up -d remote
```

What was changed in the new version after the backup (own connections, pins, keys) is not in 0.3.0; it is still in the database `remote_040`. Connections kept in JulOS are not touched by any of this. The data volume needs no restore: both versions read it.

## Tried on 23 Dec 2026

With the real images and a throwaway PostgreSQL 18: an account with a second factor, the connection to a stand-in JulOS and a saved connection made in 0.3.0; dump and archive; the new version on the same database (same account, still signed in, the connection in the list); back as above, 0.3.0 with the same account and connection. The commands were run with plain `docker`, not through a Compose file.
