# Testing

## Unit and workflow tests

Run `node --test` from the repository root. The suite discovers tests in
`tests/`.

The workflow change-detection tests require a POSIX environment with Bash, Git
and jq; the Docker command mock also requires POSIX. These tests are skipped
when their requirements are unavailable. Run the suite on Linux with those
prerequisites to exercise them. The Compose configuration test additionally
requires the Docker Compose CLI. These checks do not build or start containers.

For a pull request, `scripts/ci-local.sh` runs the same suite on a clean,
pushed tree and reports it as the `test` commit status.

## FrankenPHP container checks

```bash
RUN_CONTAINER_TESTS=1 node --test tests/container-integration.test.mjs
```

PowerShell: `$env:RUN_CONTAINER_TESTS="1"; node --test tests/container-integration.test.mjs`.

It builds each supported FrankenPHP runtime and validates its Caddy
configuration, PHP extensions and WP-CLI wrapper inside temporary containers.
Docker and network access for the build are required; this can take
considerable time. Temporary test image tags are removed afterwards. The broader
`images/frankenphp/structure-test.yaml` can also be run with
container-structure-test.

## Published images

```bash
node scripts/smoke-published.mjs                       # every target
node scripts/smoke-published.mjs frankenphp:8.3 node   # selected targets
node scripts/smoke-published.mjs --list                # targets, no Docker needed
```

The script pulls the current tags, verifies their resolved digests against
`versions.json`, and tests those exact digests on the local Docker platform.
FrankenPHP checks Caddy configuration, PHP extensions and the HTTP liveness
endpoint in an isolated container; other images get a basic executable/version
check. It does not test application readiness or database operations. Docker
and registry access are required; downloaded images remain in the local Docker
cache. Before publication, a digest mismatch can be expected if the catalog and
registry are not yet in sync.

## Stack services

```bash
RUN_SERVICE_TESTS=1 node --test tests/services-integration.test.mjs
```

PowerShell: `$env:RUN_SERVICE_TESTS="1"; node --test tests/services-integration.test.mjs`.

It starts MariaDB, PostgreSQL and Valkey in an isolated Compose project, waits
for their configured healthchecks, checks Valkey authentication, and connects
to all three from the pinned FrankenPHP image. Docker and access to the image
registries are required. The test removes its own containers, network and
temporary volumes afterwards; no host ports are published.

## Backup and restore

```bash
RUN_BACKUP_TESTS=1 node --test tests/backup-restore.test.mjs
```

PowerShell: `$env:RUN_BACKUP_TESTS="1"; node --test tests/backup-restore.test.mjs`.

It starts the default MariaDB and PostgreSQL lines in two isolated Compose
projects, dumps sample tables from one, restores them into fresh volumes in the
other, and verifies the restored rows. Docker and registry access are required.
The temporary containers, networks and volumes are removed afterwards; no host
ports are published. This is a small database round-trip test, not a production
backup procedure: it does not cover site files, database users, major-version
migration, or rollback.
