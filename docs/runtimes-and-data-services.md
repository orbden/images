# Runtimes and data services

## PHP lines

FrankenPHP runtimes cover PHP 8.2 to 8.5 (pools `fp1-php82` to `fp1-php85`,
tags `1-php8.2` to `1-php8.5`); the PHP 8.3 pool is the default and the ingress
carrier. PHP 8.2 is on-demand behind the `php-8.2` Compose profile like 8.4 and
8.5. PHP versions that are past their support window are not offered.

For the per-application FrankenPHP model, Caddy templates, worker policy and
Cloudflare/direct-origin setup, see
[images/frankenphp/README.md](../images/frankenphp/README.md).

## MariaDB lines

MariaDB ships as parallel lines, each with its own service and volume:
`mariadb-11` (11.4 LTS, volume `mariadb_data`) and `mariadb-13` (13.0, volume
`mariadb_13_data`, profile `db-13`). The stack starts one primary line; the
other stays off until its profile is requested. Lines never share a data
directory and nothing migrates data between them.

## PostgreSQL

PostgreSQL ships as parallel major lines, each with its own service and data
volume, with the upstream multi-platform image pinned in `versions.json`:
`postgres-18` (default, volume `postgres_18_data`) and `postgres-19`
(`postgres_19_data`, profile `postgres-19`). Each line mounts its volume at
`/var/lib/postgresql` and sets `PGDATA=/var/lib/postgresql/<major>/docker`.
Lines never share a data directory and nothing migrates data between them. The
standalone `images/postgres/docker-compose.yml` runs the default line (18).

`node scripts/build.mjs postgres` pulls the exact official upstream image; it
does not try to build a missing Dockerfile. The local stack overlay uses that
same pin. Production Compose uses its GHCR mirror, which the image workflow
publishes from the catalog digest rather than from a mutable upstream tag.

## Valkey connections

In the full stack, PHP runtime containers can connect to Valkey through
`/run/valkey/valkey.sock`. The socket is shared through a dedicated volume,
mounted read-only in each runtime. Its mode is `777` because each site process
runs under a dedicated UID/GID without supplementary groups; only containers
with the socket volume mounted can reach it.

Access is controlled by ACL (Valkey 9): the `default` user is off and the only
built-in user is `wcp_admin`, whose password is `VALKEY_ADMIN_PASSWORD` (set in
`.env`; the stack deploy generates it). Each site gets its own user
`site_<domain>` from the operations engine (`valkey.provisionSite`) and its own
numbered database (the panel's DB slot, 1-255): the user can read and write only
that database, may `FLUSHDB` and `SCAN` it, and cannot `SELECT` another one, run
`FLUSHALL`, `KEYS`, `CONFIG` or other administrative commands. Users are kept in
`/data/users.acl` (hashed passwords). Point the application's client at the
socket path with the site's user, password and database number.

OrbDen talks to Valkey with
`docker exec <valkey> sh /etc/valkey/wcp-valkey-cli.sh <command>`, which reads
the administrator password from the container's own environment.

Valkey also listens on port `6379` on the private `backend` network. This keeps
network clients and OrbDen commands working. The standalone Valkey Compose file
uses that network connection; its socket is not shared with separately started
application containers.
