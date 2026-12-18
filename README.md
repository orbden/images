# images

Custom Docker images for the OrbDen hosting stack — each one is a thin wrapper around an official base image with performance-tuned configuration baked in.

## Images

| Image          | Base                   | Description                                                     |
| -------------- | ---------------------- | --------------------------------------------------------------- |
| `frankenphp`   | `dunglas/frankenphp`   | PHP runtime + Caddy web server, WordPress-tuned                 |
| `mariadb`      | `mariadb`              | MariaDB with performance-tuned `conf.d`                         |
| `valkey`       | `valkey/valkey`        | Redis-compatible object cache                                   |
| `postgres`     | `postgres`             | PostgreSQL (official image, no custom build)                    |
| `meilisearch`  | `getmeili/meilisearch` | Lightweight full-text search engine (Elasticsearch alternative) |
| `mailpit`      | `axllent/mailpit`      | Catches outgoing mail from staging sites                        |
| `pgbouncer`    | `edoburu/pgbouncer`    | Connection pooler in front of PostgreSQL                        |
| `node`         | `node`                 | Node.js LTS, for temporary npm builds and per-application Node servers |
| `rust`         | `rust`                 | Rust toolchain, for temporary cargo builds of hosted Rust applications |
| `rust-runtime` | `debian`               | Debian 12 slim, runs a compiled Rust or Go application binary   |
| `go`           | `golang`               | Go toolchain, for temporary go builds of hosted Go applications |

All images are published to `ghcr.io/orbden/<image>` for `linux/amd64` and `linux/arm64` (x86 servers, Apple Silicon, AWS Graviton, Raspberry Pi).

## Quick start

```bash
cp .env.example .env                                  # then set the passwords
node scripts/build.mjs                                # build / pull every image
docker compose -p wcp -f stack/docker-compose.v2.yml up -d
```

## Layout

| Path            | What it holds |
| --------------- | ------------- |
| `images/`       | One folder per image or service: its configuration, standalone `docker-compose.yml` and, for FrankenPHP, the `Dockerfile` |
| `stack/`        | The full stack's Compose files and helper scripts |
| `versions.json` | Every pinned image version and digest |
| `scripts/`      | Local build, smoke-test and CI helpers |
| `tests/`        | `node --test` suite |
| `docs/`         | Documentation |

## Documentation

- [Building and running](docs/running.md): local builds, single services, the full stack, local mode, Mailpit and PgBouncer
- [Runtimes and data services](docs/runtimes-and-data-services.md): PHP, MariaDB and PostgreSQL lines, Valkey connections
- [Versions and published images](docs/versions.md): GHCR tags, `versions.json`, automatic updates
- [Testing](docs/testing.md)
- [Contributing](docs/contributing.md)
- [FrankenPHP image](images/frankenphp/README.md), [stack](stack/README.md), [stack recovery](stack/RECOVERY.md)
