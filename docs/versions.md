# Versions and published images

## Published images (GHCR)

Every push to `main` that changes an image input builds or re-tags that image
and pushes it to GitHub Container Registry:

```bash
docker pull ghcr.io/orbden/frankenphp:1-php8.3
docker pull ghcr.io/orbden/mariadb:11.4
docker pull ghcr.io/orbden/mariadb:13.0
docker pull ghcr.io/orbden/postgres:18
docker pull ghcr.io/orbden/postgres:19
docker pull ghcr.io/orbden/valkey:9
docker pull ghcr.io/orbden/meilisearch:1.53.3
docker pull ghcr.io/orbden/node:24
docker pull ghcr.io/orbden/rust:1
docker pull ghcr.io/orbden/rust-runtime:12
docker pull ghcr.io/orbden/go:1
docker pull ghcr.io/orbden/mailpit:1.35.1
docker pull ghcr.io/orbden/pgbouncer:1.26.2-p0
```

Every image is published for `linux/amd64` and `linux/arm64`. The digests
pinned in `versions.json` and the Compose files are multi-platform indexes, so
the same pin pulls the right variant on x86 and ARM hosts.

FrankenPHP is built here; its published digests are build outputs and are
pinned in a follow-up change once the build has run. The other images are
re-tagged upstream images, published under the upstream digest.

## versions.json

All image versions live in `versions.json`. The
`.github/scripts/check-docker-versions.mjs` script checks Docker Hub for new
releases; run it on your machine about once a month and commit the result (the
hosted `update-versions.yml` workflow is manual only, because hosted minutes are
metered). A new major line is reported but never applied automatically. The
Cloudflare proxy ranges are refreshed the same way with
`node .github/scripts/update-cloudflare-ranges.mjs`.

`downloads` in the same file pins application archives the panel installs (for
example Joomla's full package): an HTTPS URL on the project's own release server
and the file's SHA-256, which the engine checks before unpacking. It is outside
`images`, so changing it rebuilds no image; it is updated by hand.

To check manually:

```bash
DRY_RUN=true node .github/scripts/check-docker-versions.mjs   # report only
node .github/scripts/check-docker-versions.mjs                # update versions.json and the Compose pins
```

To check published images against `versions.json`, see
[testing.md](testing.md#published-images).
