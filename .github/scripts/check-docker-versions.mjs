#!/usr/bin/env node
/**
 * Queries Docker Hub for the latest stable versions of each image in
 * versions.json and updates the file in-place.
 *
 * Outputs GitHub Actions step outputs:
 *   changed  — "true" | "false"
 *   date     — YYYY-MM-DD
 *   table    — markdown table rows for the PR body
 */

import { existsSync, readFileSync, writeFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { appendOutputs, fetchOk, pinnedReferences, readJson, writeJson } from "./lib.mjs";

const __dir = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dir, "..", "..");
const VERSIONS_PATH = join(ROOT, "versions.json");
const COMPOSE_PATHS = [
  join(ROOT, "stack", "docker-compose.v2.yml"),
  join(ROOT, "stack", "docker-compose.v2.local.yml"),
  join(ROOT, "images", "mariadb", "docker-compose.yml"),
  join(ROOT, "images", "postgres", "docker-compose.yml"),
  join(ROOT, "images", "valkey", "docker-compose.yml"),
  join(ROOT, "images", "meilisearch", "docker-compose.yml"),
  join(ROOT, "images", "mailpit", "docker-compose.yml"),
  join(ROOT, "images", "pgbouncer", "docker-compose.yml"),
];

const DRY_RUN = process.env.DRY_RUN === "true";

// ── Docker Hub helpers ────────────────────────────────────────────────────────

// Images such as node and golang publish hundreds of variant tags a week, so
// the tag a release line uses (`24-bookworm-slim`) can fall outside the first
// page. `nameFilter` narrows the query to tags containing that text, and up
// to `maxPages` pages are read.
async function fetchTags(image, { nameFilter = "", pageSize = 100, maxPages = 5 } = {}) {
  const [namespace, name] = image.includes("/")
    ? image.split("/")
    : ["library", image];
  const filter = nameFilter ? `&name=${encodeURIComponent(nameFilter)}` : "";
  let url = `https://hub.docker.com/v2/repositories/${namespace}/${name}/tags?page_size=${pageSize}&ordering=last_updated${filter}`;
  const results = [];
  for (let page = 0; url && page < maxPages; page++) {
    const res = await fetchOk(
      url,
      { headers: { Accept: "application/json" } },
      (target, response) => `Docker Hub ${target} → ${response.status}`,
    );
    const data = await res.json();
    results.push(...(data.results ?? []));
    url = data.next ?? null;
  }
  return results;
}

/**
 * Splits a `versions.json` `tagPattern` (e.g. `"{version}-alpine"`,
 * `"v{version}"`) around its `{version}` placeholder.
 */
function splitTagPattern(tagPattern) {
  const idx = tagPattern.indexOf("{version}");
  return {
    prefix: tagPattern.slice(0, idx),
    suffix: tagPattern.slice(idx + "{version}".length),
  };
}

/**
 * Returns the latest stable version on the currently selected release line
 * whose tag is built from `tagPattern`,
 * e.g. `{version}-alpine` for postgres - actually exists on Docker Hub with:
 *  - a semver-ish version part (digits and dots only, no alpha/beta/rc)
 *  - both linux/amd64 AND linux/arm64 support
 * Matching the exact tag shape (not just any numeric-looking tag) matters
 * because `build-push.yml` re-tags that specific upstream tag - a bare
 * numeric tag can go multi-arch before its `-alpine` counterpart does. The
 * precision already declared in versions.json is preserved: a major pin keeps
 * tracking that major, a major.minor pin keeps that line, and a full semver pin
 * receives patches on its major.minor line. A newer major is reported
 * separately; it is never substituted for an existing user-selectable line.
 */
async function latestStableVersion(image, currentMajor, tagPattern) {
  const { prefix, suffix } = splitTagPattern(tagPattern);
  const tags = await fetchTags(image, { nameFilter: suffix.replace(/^-/, "") });

  const stable = tags.filter((t) => {
    const name = t.name;
    if (!name.startsWith(prefix) || !name.endsWith(suffix)) return false;
    const version = name.slice(prefix.length, name.length - suffix.length);
    const stableVersion = image === "edoburu/pgbouncer" ? /^\d+\.\d+\.\d+-p\d+$/ : /^\d+(\.\d+)*$/;
    if (!stableVersion.test(version)) return false;
    if (/alpha|beta|rc|preview|dev/i.test(version)) return false;
    const images = t.images ?? [];
    const hasAmd64 = images.some((i) => i.architecture === "amd64" && i.os === "linux");
    const hasArm64 = images.some((i) => i.architecture === "arm64" && i.os === "linux");
    return hasAmd64 && hasArm64;
  });

  if (stable.length === 0) return null;

  const versionOf = (name) => name.slice(prefix.length, name.length - suffix.length);

  stable.sort((a, b) => {
    const av = versionOf(a.name).split(/\.|-p/).map(Number);
    const bv = versionOf(b.name).split(/\.|-p/).map(Number);
    for (let i = 0; i < Math.max(av.length, bv.length); i++) {
      const diff = (bv[i] ?? 0) - (av[i] ?? 0);
      if (diff !== 0) return diff;
    }
    return 0;
  });

  const overallBest = versionOf(stable[0].name);
  const currentParts = String(currentMajor).split(".");
  const lineParts = currentParts.slice(0, Math.min(2, currentParts.length));
  const compatible = stable.find((tag) => {
    const candidate = versionOf(tag.name).split(".");
    return lineParts.every((part, index) => candidate[index] === part);
  });
  if (!compatible) return null;

  const best = versionOf(compatible.name);
  const parts = best.split(".");
  const precision = Math.max(1, currentParts.length);
  const platformDigests = Object.fromEntries(
    (compatible.images ?? [])
      .filter(
        (image) =>
          image.os === "linux" &&
          ["amd64", "arm64"].includes(image.architecture) &&
          /^sha256:[a-f0-9]{64}$/.test(image.digest ?? ""),
      )
      .map((image) => [`linux/${image.architecture}`, image.digest]),
  );
  return {
    version: parts.slice(0, precision).join("."),
    // The full upstream version the pinned digest was resolved from (for
    // example `9.1.3` for the `9` line). Consumers compare it to decide
    // whether an update stays within the same minor.
    resolvedVersion: best,
    digest: compatible.digest,
    platformDigests,
    newerMajor:
      overallBest.split(".")[0] !== currentParts[0] ? overallBest : null,
  };
}

// ── FrankenPHP: check latest PHP version available ────────────────────────────

async function latestFrankenPhpVersion(currentVersion) {
  const tags = await fetchTags("dunglas/frankenphp");
  const phpVersions = new Set();

  for (const t of tags) {
    const m = t.name.match(/^[\d.]+-php(\d+\.\d+)$/);
    if (!m) continue;
    const images = t.images ?? [];
    const hasAmd64 = images.some((i) => i.architecture === "amd64" && i.os === "linux");
    const hasArm64 = images.some((i) => i.architecture === "arm64" && i.os === "linux");
    if (hasAmd64 && hasArm64) phpVersions.add(m[1]);
  }

  const frankenVersions = tags
    .filter((t) => /^[\d.]+-php\d+\.\d+$/.test(t.name))
    .map((t) => t.name.split("-")[0])
    .filter((v) => /^\d+(\.\d+)*$/.test(v));

  frankenVersions.sort((a, b) => {
    const av = a.split(".").map(Number);
    const bv = b.split(".").map(Number);
    for (let i = 0; i < Math.max(av.length, bv.length); i++) {
      const diff = (bv[i] ?? 0) - (av[i] ?? 0);
      if (diff !== 0) return diff;
    }
    return 0;
  });

  return {
    version: frankenVersions[0] ?? currentVersion,
    phpVersions: [...phpVersions].sort((a, b) => {
      const [am, an] = a.split(".").map(Number);
      const [bm, bn] = b.split(".").map(Number);
      return bm - am || bn - an;
    }),
  };
}

// ── Main ──────────────────────────────────────────────────────────────────────

const versions = readJson(VERSIONS_PATH);
const originalVersions = structuredClone(versions);
const tableRows = [];
const majorRows = [];
let changed = false;

console.log("Checking Docker Hub for latest versions…\n");

/**
 * Services shaped as `{ runtimes: [...] }` (multiple coexisting major
 * lines, each its own compose service + volume - see image_catalog.rs)
 * instead of a single flat `version`/`digest`. Each runtime's line is
 * bumped independently (patch/minor only, same `latestStableVersion`
 * line-matching rule as everything else); a brand new major never becomes
 * a new runtime entry here - that also needs a compose service block and
 * Rust catalog wiring, so it stays a reported candidate for a human to add.
 */
const RUNTIME_ARRAY_SERVICES = new Set(["mariadb", "postgres"]);

async function checkRuntimeArrayService(key, cfg) {
  let changed = false;
  const extraByRuntime = {};
  let highestMajorSeen = -1;
  let newestMajorCandidate = null;

  for (const tuple of cfg.runtimes) {
    process.stdout.write(`  ${key}/${tuple.id} (${cfg.image}) … `);
    const result = await latestStableVersion(cfg.image, tuple.version, cfg.tagPattern);
    if (!result) {
      console.log("⚠ could not determine latest version, skipping");
      continue;
    }
    const extra = {};
    if (result.version !== tuple.version) extra.version = result.version;
    if (result.digest !== tuple.digest) extra.digest = result.digest;
    if (result.resolvedVersion !== tuple.resolvedVersion) extra.resolvedVersion = result.resolvedVersion;
    if (
      Object.keys(result.platformDigests).length === 2 &&
      JSON.stringify(result.platformDigests) !== JSON.stringify(tuple.platformDigests)
    ) {
      extra.platformDigests = result.platformDigests;
    }

    const major = Number(tuple.majorLine);
    if (Number.isFinite(major)) highestMajorSeen = Math.max(highestMajorSeen, major);
    if (result.newerMajor) newestMajorCandidate = result.newerMajor;

    if (Object.keys(extra).length > 0) {
      console.log(extra.version ? `${tuple.version} → ${extra.version}` : `${tuple.version} (digest refresh)`);
      extraByRuntime[tuple.id] = extra;
      changed = true;
      tableRows.push(
        `| ${key} (${tuple.id}) | \`${tuple.version}\` | \`${extra.version ?? "digest refresh"}\` |`,
      );
    } else {
      console.log(`${tuple.version} (no change)`);
    }
  }

  if (newestMajorCandidate) {
    const newestMajor = Number(newestMajorCandidate.split(".")[0]);
    if (Number.isFinite(newestMajor) && newestMajor > highestMajorSeen) {
      majorRows.push(`| ${key} | current lines: ${cfg.runtimes.map((t) => t.majorLine).join(", ")} | \`${newestMajorCandidate}\` |`);
    }
  }

  if (changed) {
    versions.images[key].runtimes = cfg.runtimes.map((tuple) =>
      extraByRuntime[tuple.id] ? { ...tuple, ...extraByRuntime[tuple.id] } : tuple,
    );
  }
  return changed;
}

for (const [key, cfg] of Object.entries(versions.images)) {
  if (RUNTIME_ARRAY_SERVICES.has(key)) {
    try {
      if (await checkRuntimeArrayService(key, cfg)) changed = true;
    } catch (err) {
      console.log(`ERROR: ${err.message}`);
    }
    continue;
  }

  process.stdout.write(`  ${key} (${cfg.image}) … `);
  try {
    let newVersion;
    let extraChanges = {};

    if (key === "frankenphp") {
      // `version` is the published major line (`1-php8.3`, runtime ids
      // `fp1-*`) and never changes here; the exact release the image builds
      // on is `baseVersion`.
      const result = await latestFrankenPhpVersion(cfg.baseVersion ?? cfg.version);
      newVersion = cfg.version;
      if (
        result.version.split(".")[0] === cfg.version &&
        result.version !== (cfg.baseVersion ?? cfg.version)
      ) {
        extraChanges.baseVersion = result.version;
      }
      // The offered PHP set is curated (end-of-life versions stay out), so a
      // PHP version newer than every current one is only reported as a
      // candidate; older upstream tags never widen the set.
      const newest = (list) => Math.max(...list.map((v) => { const [a, b] = v.split(".").map(Number); return a * 100 + b; }));
      const known = cfg.phpVersions ?? [];
      const fresh = result.phpVersions.filter((v) => !known.includes(v));
      if (known.length && fresh.some((v) => newest([v]) > newest(known))) {
        majorRows.push(`| frankenphp (PHP) | ${known.join(", ")} | \`${fresh.filter((v) => newest([v]) > newest(known)).join(", ")}\` |`);
      }
    } else {
      const result = await latestStableVersion(cfg.image, cfg.version, cfg.tagPattern);
      newVersion = result?.version ?? null;
      if (result?.digest && result.digest !== cfg.digest) {
        extraChanges.digest = result.digest;
      }
      if (result?.resolvedVersion && result.resolvedVersion !== cfg.resolvedVersion) {
        extraChanges.resolvedVersion = result.resolvedVersion;
      }
      if (
        result &&
        Object.keys(result.platformDigests).length === 2 &&
        JSON.stringify(result.platformDigests) !== JSON.stringify(cfg.platformDigests)
      ) {
        extraChanges.platformDigests = result.platformDigests;
      }
      if (result?.newerMajor) {
        majorRows.push(`| ${key} | \`${cfg.version}\` | \`${result.newerMajor}\` |`);
      }
    }

    if (!newVersion) {
      console.log("⚠ could not determine latest version, skipping");
      continue;
    }

    const old = cfg.version;
    const hasVersionChange = newVersion !== old;
    const hasExtraChanges = Object.keys(extraChanges).length > 0;

    if (key === "frankenphp" && extraChanges.baseVersion && !DRY_RUN) {
      // Keep the Dockerfile default aligned with the catalog's base release.
      const dockerfile = join(ROOT, "images", "frankenphp", "Dockerfile");
      writeFileSync(
        dockerfile,
        readFileSync(dockerfile, "utf8").replace(/^ARG FRANKENPHP_VERSION=.*$/m, `ARG FRANKENPHP_VERSION=${extraChanges.baseVersion}`),
        "utf8",
      );
    }

    if (hasVersionChange || hasExtraChanges) {
      console.log(
        hasVersionChange ? `${old} → ${newVersion}` : `${old} (digest refresh)`,
      );
      versions.images[key].version = newVersion;
      Object.assign(versions.images[key], extraChanges);
      changed = true;
      if (hasVersionChange) {
        tableRows.push(`| ${key} | \`${old}\` | \`${newVersion}\` |`);
      } else {
        tableRows.push(`| ${key} | \`${old}\` | digest refresh |`);
      }
    } else {
      console.log(`${old} (no change)`);
    }
  } catch (err) {
    console.log(`ERROR: ${err.message}`);
  }
}

const today = new Date().toISOString().slice(0, 10);
versions._updated = today;

if (changed && !DRY_RUN) {
  writeJson(VERSIONS_PATH, versions);
  for (const path of COMPOSE_PATHS) {
    if (!existsSync(path)) continue;
    let content = readFileSync(path, "utf8");
    const original = content;
    for (const [key, next] of Object.entries(versions.images)) {
      const previous = originalVersions.images[key];
      if (!previous || key === "frankenphp") continue;

      if (RUNTIME_ARRAY_SERVICES.has(key)) {
        for (const nextTuple of next.runtimes) {
          const prevTuple = previous.runtimes.find((t) => t.id === nextTuple.id);
          if (!prevTuple) continue;
          const from = pinnedReferences(previous, prevTuple);
          const to = pinnedReferences(next, nextTuple);
          from.forEach((reference, i) => {
            content = content.replaceAll(reference, to[i]);
          });
          content = content
            .replaceAll(
              `${key.toUpperCase()}_VERSION:-${prevTuple.version}`,
              `${key.toUpperCase()}_VERSION:-${nextTuple.version}`,
            );
        }
        continue;
      }

      const from = pinnedReferences(previous, previous);
      const to = pinnedReferences(next, next);
      from.forEach((reference, i) => {
        content = content.replaceAll(reference, to[i]);
      });
      content = content
        .replaceAll(
          `${key.toUpperCase()}_VERSION:-${previous.version}`,
          `${key.toUpperCase()}_VERSION:-${next.version}`,
        );
    }
    if (content !== original) writeFileSync(path, content, "utf8");
  }
  console.log(`\n✓ Written ${VERSIONS_PATH}`);
} else if (changed && DRY_RUN) {
  console.log("\n[dry-run] Would write updated versions.json");
} else {
  console.log("\n✓ All versions are up to date.");
}

const wroteOutputs = appendOutputs(process.env.GITHUB_OUTPUT, {
  changed,
  date: today,
  table: tableRows.join("\\n"),
  major_candidates: majorRows.join("\\n"),
});
if (!wroteOutputs) {
  console.log(`\nchanged=${changed}`);
  console.log(`date=${today}`);
  if (tableRows.length) console.log("\nTable rows:\n" + tableRows.join("\n"));
  if (majorRows.length) {
    console.log("\nNew major release lines (not auto-updated):\n" + majorRows.join("\n"));
  }
}
