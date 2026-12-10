#!/usr/bin/env node
/**
 * Decides whether a published GitHub Release may publish its tag to npm. The
 * `publish` job of `.github/workflows/publish-npm.yml` runs it on the checked-out
 * tag before anything else; the procedure it serves is in
 * docs/internal/npm-release.md.
 *
 * The tag is the version. It refuses, each with one `::error::` line that says
 * what to do:
 *
 * - a tag that is not `v<major>.<minor>.<patch>`, with an optional prerelease
 *   and no build metadata;
 * - a pre-release checkbox that disagrees with the version;
 * - a stable tag on a commit that is not on `main`, or a prerelease tag on a
 *   commit on neither `main` nor a `release/*` branch;
 * - a tag whose major.minor is not the one `packages/web/package.json` carries
 *   at the tagged commit, since a minor or major release needs its own pull
 *   request first;
 * - a version npm already has;
 * - a stable version that is not newer than npm's `latest`.
 *
 * Otherwise it writes `version` and `dist_tag` (`latest`, or `next` for a
 * prerelease) to the step outputs.
 *
 * In Actions it reads `RELEASE_TAG` and `RELEASE_PRERELEASE` from the
 * environment and checks the commit the checkout holds. Outside Actions run it
 * with `--dry-run`: it reads git and npm the same way, prints what it would
 * write, and writes nothing.
 *
 *   --dry-run --tag <tag> [--prerelease] [--sha <commit>]
 *             [--assume-unpublished <version>]
 *
 * `--sha` defaults to the commit the tag points at, or HEAD when the tag does
 * not exist yet. `--assume-unpublished` treats a version as absent from npm,
 * to show what a release of it would do.
 */
import { appendFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

export const PACKAGE_NAME = "supervision";
export const MANIFEST_PATH = "packages/web/package.json";

const IDENTIFIER = "(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*)";
const VERSION = `(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-(${IDENTIFIER}(?:\\.${IDENTIFIER})*))?`;
const VERSION_PATTERN = new RegExp(`^${VERSION}$`);
const TAG_PATTERN = new RegExp(`^v${VERSION}$`);

/** A refusal the person who published the release has to act on. */
export class ReleaseTagError extends Error {
  name = "ReleaseTagError";
}

function fromMatch(match) {
  return {
    version: match[0].replace(/^v/, ""),
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? "",
  };
}

/** Parses a SemVer version without build metadata, as npm stores them. */
export function parseVersion(text) {
  const match = VERSION_PATTERN.exec(String(text));
  if (!match) {
    throw new ReleaseTagError(`"${text}" is not a SemVer version.`);
  }
  return fromMatch(match);
}

/** Parses a release tag: `v`, then a version with no build metadata. */
export function parseReleaseTag(tag) {
  const match = TAG_PATTERN.exec(String(tag));
  if (!match) {
    throw new ReleaseTagError(
      `The release tag "${tag}" is not v<major>.<minor>.<patch> with an optional -prerelease and no +build metadata. Delete this release and its tag, then publish a release tagged like vX.Y.Z, or vX.Y.Z-rc.N for a prerelease.`,
    );
  }
  return fromMatch(match);
}

function compareIdentifiers(left, right) {
  const leftNumeric = /^\d+$/.test(left);
  const rightNumeric = /^\d+$/.test(right);
  if (leftNumeric && rightNumeric) return Number(left) - Number(right);
  if (leftNumeric) return -1;
  if (rightNumeric) return 1;
  return left < right ? -1 : left > right ? 1 : 0;
}

/** SemVer precedence: negative when `left` comes first, 0 when equal. */
export function compareVersions(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  for (const part of ["major", "minor", "patch"]) {
    if (a[part] !== b[part]) return a[part] - b[part];
  }
  if (!a.prerelease || !b.prerelease) {
    return (a.prerelease ? -1 : 0) - (b.prerelease ? -1 : 0);
  }
  const leftIds = a.prerelease.split(".");
  const rightIds = b.prerelease.split(".");
  for (const [index, id] of leftIds.entries()) {
    if (index === rightIds.length) return 1;
    const order = compareIdentifiers(id, rightIds[index]);
    if (order !== 0) return order;
  }
  return leftIds.length - rightIds.length;
}

/**
 * npm's versions and `latest`, minus the versions a dry run assumes npm does
 * not have. When `latest` is one of those, the newest remaining stable version
 * stands in for it.
 */
export function assumeUnpublished(registry, versions) {
  if (versions.length === 0) return registry;
  const remaining = new Set(
    [...registry.versions].filter((version) => !versions.includes(version)),
  );
  let latest = registry.latest;
  if (latest && !remaining.has(latest)) {
    latest = [...remaining]
      .filter((version) => VERSION_PATTERN.test(version))
      .filter((version) => !parseVersion(version).prerelease)
      .sort(compareVersions)
      .at(-1);
  }
  return { versions: remaining, latest };
}

/**
 * Decides whether the release `tag`, published with the pre-release checkbox
 * `prerelease` on commit `sha`, may publish to npm. `io` reads git and npm;
 * see `defaultIo` for its methods.
 */
export async function checkRelease({ tag, prerelease, sha }, io) {
  const parsed = parseReleaseTag(tag);
  const { version, major, minor } = parsed;
  const short = sha.slice(0, 7);

  if (prerelease && !parsed.prerelease) {
    throw new ReleaseTagError(
      `${tag} is marked as a pre-release but its version has no -prerelease part. Delete this release and publish it again: untick "Set as a pre-release" to publish to latest, or tag a prerelease such as ${tag}-rc.1 to publish to next.`,
    );
  }
  if (!prerelease && parsed.prerelease) {
    throw new ReleaseTagError(
      `${tag} is a prerelease version but the release is not marked as a pre-release. Delete this release and publish it again with "Set as a pre-release" ticked, so it goes to next and leaves latest alone.`,
    );
  }

  const branches = await io.branchesContaining(sha);
  if (!prerelease && !branches.includes("main")) {
    throw new ReleaseTagError(
      `${tag} points at ${short}, which is not on main. A stable release is tagged on main: delete this release and its tag, then release again from main.`,
    );
  }
  if (
    prerelease &&
    !branches.some(
      (branch) => branch === "main" || branch.startsWith("release/"),
    )
  ) {
    throw new ReleaseTagError(
      `${tag} points at ${short}, which is on neither main nor a release/* branch. Push the commit to a release/* branch, delete this release and its tag, then release again from that branch.`,
    );
  }

  const manifest = parseVersion(await io.manifestVersion(sha));
  if (manifest.major !== major || manifest.minor !== minor) {
    throw new ReleaseTagError(
      `${tag} is a ${major}.${minor} release but ${MANIFEST_PATH} at ${short} is ${manifest.version}. A minor or major release first needs its pull request with the migration guide, the docs version line and the manifest at ${major}.${minor}.0: merge it, delete this release and its tag, then release again.`,
    );
  }

  const registry = await io.registry();
  if (registry.versions.has(version)) {
    throw new ReleaseTagError(
      `${PACKAGE_NAME} ${version} is already on npm, and npm versions are immutable. Keep this tag where it is and release a new version; if an earlier attempt of this run uploaded it, check npm view ${PACKAGE_NAME} dist-tags instead of publishing again.`,
    );
  }
  if (
    !prerelease &&
    registry.latest &&
    compareVersions(version, registry.latest) <= 0
  ) {
    throw new ReleaseTagError(
      `${tag} is not newer than ${registry.latest}, npm's latest, and latest never moves backwards. Delete this release and its tag, then release a version above ${registry.latest}.`,
    );
  }

  const distTag = prerelease ? "next" : "latest";
  return {
    version,
    distTag,
    summary: `Publishing ${PACKAGE_NAME} ${version} to npm \`${distTag}\` from ${tag} (${short}).`,
  };
}

function run(command, args) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  return result;
}

function runOrFail(command, args) {
  const result = run(command, args);
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} exited ${result.status}: ${result.stderr.trim()}`,
    );
  }
  return result.stdout;
}

/** The commit a ref names, or null when there is no such ref. */
function commitOf(ref) {
  const result = run("git", [
    "rev-parse",
    "--quiet",
    "--verify",
    `${ref}^{commit}`,
  ]);
  return result.status === 0 ? result.stdout.trim() : null;
}

/** Reads branches and the manifest through git, and the registry through npm. */
export function defaultIo() {
  return {
    async branchesContaining(sha) {
      if (!commitOf("refs/remotes/origin/main")) {
        throw new Error(
          "origin/main is missing from this checkout; check out with full history so every branch is fetched.",
        );
      }
      return runOrFail("git", [
        "branch",
        "--remotes",
        "--contains",
        sha,
        "--format=%(refname)",
      ])
        .split("\n")
        .filter((ref) => ref.startsWith("refs/remotes/origin/"))
        .map((ref) => ref.slice("refs/remotes/origin/".length))
        .filter((branch) => branch !== "HEAD");
    },

    async manifestVersion(sha) {
      return JSON.parse(runOrFail("git", ["show", `${sha}:${MANIFEST_PATH}`]))
        .version;
    },

    async registry() {
      const parsed = JSON.parse(
        runOrFail("npm", [
          "view",
          PACKAGE_NAME,
          "versions",
          "dist-tags",
          "--json",
        ]),
      );
      const versions = Array.isArray(parsed.versions)
        ? parsed.versions
        : [parsed.versions];
      return {
        versions: new Set(versions),
        latest: parsed["dist-tags"]?.latest,
      };
    },
  };
}

function readArgs(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      "dry-run": { type: "boolean", default: false },
      tag: { type: "string" },
      prerelease: { type: "boolean" },
      sha: { type: "string" },
      "assume-unpublished": { type: "string", multiple: true, default: [] },
    },
  });
  return {
    dryRun: values["dry-run"],
    tag: values.tag,
    prerelease: values.prerelease,
    sha: values.sha,
    assumeUnpublished: values["assume-unpublished"],
  };
}

function readPrereleaseFlag(value) {
  if (value === "true") return true;
  if (value === "false") return false;
  throw new ReleaseTagError(
    `RELEASE_PRERELEASE must be true or false, not "${value}".`,
  );
}

/** The release to check, from the environment in Actions or flags in a dry run. */
function readRelease(flags, env) {
  if (!flags.dryRun) {
    if (
      flags.tag !== undefined ||
      flags.prerelease !== undefined ||
      flags.sha !== undefined ||
      flags.assumeUnpublished.length > 0
    ) {
      throw new ReleaseTagError(
        "--tag, --prerelease, --sha and --assume-unpublished need --dry-run.",
      );
    }
    if (env.GITHUB_ACTIONS !== "true") {
      throw new ReleaseTagError(
        "Outside GitHub Actions run it with --dry-run and --tag.",
      );
    }
    const tag = env.RELEASE_TAG ?? "";
    parseReleaseTag(tag);
    const sha = commitOf("HEAD");
    const tagged = commitOf(`refs/tags/${tag}`);
    if (!tagged || tagged !== sha) {
      throw new ReleaseTagError(
        `The checkout is at ${sha?.slice(0, 7)} but ${tag} points at ${tagged?.slice(0, 7) ?? "nothing"}; the workflow has to check out the release tag.`,
      );
    }
    return {
      tag,
      prerelease: readPrereleaseFlag(env.RELEASE_PRERELEASE),
      sha,
    };
  }

  if (!flags.tag) {
    throw new ReleaseTagError("A dry run needs --tag, such as --tag vX.Y.Z.");
  }
  parseReleaseTag(flags.tag);
  const tagged = commitOf(`refs/tags/${flags.tag}`);
  const sha = flags.sha ? commitOf(flags.sha) : (tagged ?? commitOf("HEAD"));
  if (!sha) {
    throw new ReleaseTagError(`--sha ${flags.sha} names no commit.`);
  }
  if (tagged && tagged !== sha) {
    throw new ReleaseTagError(
      `${flags.tag} already points at ${tagged.slice(0, 7)}, not ${sha.slice(0, 7)}, and a release tag never moves.`,
    );
  }
  return { tag: flags.tag, prerelease: flags.prerelease ?? false, sha };
}

function writeResult({ version, distTag, summary }, { dryRun }) {
  const outputs = `version=${version}\ndist_tag=${distTag}\n`;
  process.stdout.write(dryRun ? `[dry run] would write:\n${outputs}` : outputs);
  console.log(summary);
  if (dryRun) return;
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, outputs);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  }
}

async function main(argv) {
  const flags = readArgs(argv);
  const release = readRelease(flags, process.env);
  const real = defaultIo();
  const io = {
    ...real,
    async registry() {
      return assumeUnpublished(await real.registry(), flags.assumeUnpublished);
    },
  };
  writeResult(await checkRelease(release, io), flags);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    if (!(error instanceof ReleaseTagError)) throw error;
    console.log(`::error::${error.message}`);
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${error.message}\n`);
    }
    process.exitCode = 1;
  });
}
