# Contributing

We welcome pull requests. Before opening one, please read the guidelines below —
they exist to protect the stability of a production system.

## What we accept

- Bug fixes (misconfiguration, broken healthchecks, incorrect defaults)
- Security improvements (hardening, reducing attack surface)
- Performance tuning backed by benchmarks or clear reasoning
- Support for new PHP versions or updated base image tags

## What we do not accept

- Changes that alter the external API of an image (ports, environment variable
  names, volume paths) — these are consumed by production services and breaking
  changes cascade
- Restructuring the repo layout or renaming files — this repo is a submodule and
  path changes break upstream consumers
- Experimental or "nice to have" features without a clear production use case

## How to open a pull request

1. Fork the repo and create a branch from `main`
2. Make the smallest change that solves the problem — one concern per PR
3. Run `node --test` and test image changes locally with `node scripts/build.mjs`
   before pushing (see [testing.md](testing.md))
4. Describe in the PR body: what the problem is, what you changed, and how you
   tested it

PRs that touch production-critical configs (Caddyfile, php.ini, MariaDB tuning)
will be reviewed carefully and may take longer. We may ask for evidence
(benchmarks, logs) before merging.

If you are unsure whether a change is in scope, open an issue first.
