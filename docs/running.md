# Building and running

## Build or pull the images locally

```bash
cp .env.example .env
# Edit .env — set passwords; stack image versions come from versions.json

node scripts/build.mjs                   # all supported PHP runtimes + data services
node scripts/build.mjs frankenphp:8.3     # build one PHP runtime
node scripts/build.mjs mariadb valkey     # pull pinned official data-service images
node scripts/build.mjs --list             # inspect without building
```

Each supported PHP runtime is built with its own catalog tag. Existing images
are reused on the same platform; `--force` rebuilds them. No additional global
builder is created.

## Running one service

Each folder under `images/` has a `docker-compose.yml` for running that service
on its own:

```bash
docker compose -f images/frankenphp/docker-compose.yml up -d
docker compose -f images/mariadb/docker-compose.yml up -d
docker compose -f images/valkey/docker-compose.yml up -d
docker compose -f images/postgres/docker-compose.yml up -d
```

These read the repository's `.env` and join an _external_ `backend` network so
several of them can be started independently and still reach each other. It
defaults to `wcp_backend` — the name `stack/docker-compose.v2.yml` creates under
project `wcp` — so starting one of these alongside an already-running v2 stack
lets it join that stack.

## Running the full stack

The full stack is the ingress plus one runtime pool per PHP version (see
docs/devdocs/runtime-platform/README.md in the OrbDen repo):

```bash
docker compose -p wcp -f stack/docker-compose.v2.yml up -d
```

For CMS-specific deployment checks and current automation boundaries, see
[stack/README.md](../stack/README.md); for recovery steps, see
[stack/RECOVERY.md](../stack/RECOVERY.md).

### Local mode

Local mode uses locally built FrankenPHP and the pinned official data-service
images; prepare them with `node scripts/build.mjs`. Ingress keeps the PHP 8.3
carrier image; its PHP version does not select a site runtime.

`WCP_INGRESS_D`, `WCP_RUNTIME_D`, `WCP_WWW_ROOT` and `WCP_CADDY_LOG` must point
at local sandbox directories. They replace the `/etc/wcp/*`, `/var/www` and
`/var/log/caddy` host paths a real managed server uses. Optional PHP pools use
`WCP_RUNTIME_82_D`, `WCP_RUNTIME_84_D` and `WCP_RUNTIME_85_D` (defaults:
`php82`/`php84`/`php85` below `WCP_RUNTIME_D`). `WCP_SITE_SERVICES_D` and
`WCP_TOOLS_D` default to `site-services` and `tools` below that same sandbox
directory.

```bash
docker compose -p wcp -f stack/docker-compose.v2.yml -f stack/docker-compose.v2.local.yml up -d
```

## Optional services

| Service | Start with Docker Compose | Application connection |
| --- | --- | --- |
| Mailpit | Set `SITE_NETWORK` to an existing private staging network, then run `docker compose -p shop-staging-mail -f images/mailpit/docker-compose.yml up -d`. Use a separate project, network and `MAILPIT_UI_PORT` for each inbox. | Send staging SMTP to `mailpit:1025`. View messages at `http://127.0.0.1:8025` on the host or through SSH forwarding. The named volume retains up to 500 messages. |
| PgBouncer | Set `PG_NETWORK` to the network shared by the app and PostgreSQL. Supply `DB_HOST` (the specific PostgreSQL service), `DB_NAME`, `DB_USER` and `DB_PASSWORD` through a private Compose env file. Run `docker compose --env-file pool.env -f images/pgbouncer/docker-compose.yml up -d`. | Connect to `pgbouncer:6432` with the application's database and role. Session pooling defaults to 10 backend connections per pool. Run a query through it before switching application traffic. |

For the per-application FrankenPHP model, Caddy templates, worker policy and
Cloudflare/direct-origin setup, see
[images/frankenphp/README.md](../images/frankenphp/README.md).
