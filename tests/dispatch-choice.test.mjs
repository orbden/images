import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const directory = dirname(dirname(fileURLToPath(import.meta.url)));
const text = readFileSync(join(directory, ".github/workflows/build-push.yml"), "utf8").replace(/\r\n/g, "\n");

// Build job -> the value of the `images` input that selects it.
const JOBS = {
  "frankenphp-build": "frankenphp",
  "frankenphp-merge": "frankenphp",
  mariadb: "mariadb",
  postgres: "postgres",
  valkey: "valkey",
  meilisearch: "meilisearch",
  node: "node",
  rust: "rust",
  "rust-runtime": "rust-runtime",
  go: "go",
  mailpit: "mailpit",
  pgbouncer: "pgbouncer",
};

function condition(job) {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line === `  ${job}:`);
  assert.ok(start > 0, `job ${job} not found`);
  const line = lines.slice(start).find((candidate) => /^    if: /.test(candidate));
  assert.ok(line, `job ${job} has no condition`);
  return line;
}

test("the manual run offers every image and all", () => {
  const options = [...text.matchAll(/^\s+- ([a-z-]+)$/gm)].map((match) => match[1]);
  for (const choice of new Set(["all", ...Object.values(JOBS)])) assert.ok(options.includes(choice), `option ${choice}`);
});

test("a manual run builds only the chosen image, or all of them", () => {
  for (const [job, image] of Object.entries(JOBS)) {
    const line = condition(job);
    assert.ok(line.includes(`github.event_name == 'workflow_dispatch' && (inputs.images == 'all' || inputs.images == '${image}')`), `${job} must follow the choice`);
  }
});

test("a manual run never builds an image because it reads as changed", () => {
  // A dispatch has no base commit, so every image reads as changed.
  for (const job of Object.keys(JOBS)) {
    assert.match(condition(job), /github\.event_name != 'workflow_dispatch' && needs\.versions\.outputs\.[a-z_]+_changed == 'true'/, job);
  }
});
