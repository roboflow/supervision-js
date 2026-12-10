import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import test from "node:test";

import {
  assumeUnpublished,
  checkRelease,
  compareVersions,
  parseReleaseTag,
  ReleaseTagError,
} from "./release-tag.mjs";

const MAIN_SHA = "a".repeat(40);
const BRANCH_SHA = "b".repeat(40);
const RELEASE_BRANCH_SHA = "c".repeat(40);

/** A repository and registry where main's manifest is 0.3.6 and npm's latest is 0.3.6. */
function fakeIo({
  manifest = "0.3.6",
  versions = ["0.3.4", "0.3.5", "0.3.6", "0.2.17-release-race.0"],
  latest = "0.3.6",
  tags = {},
} = {}) {
  const branches = {
    [MAIN_SHA]: ["main", "release/0.3"],
    [BRANCH_SHA]: ["feature/thing"],
    [RELEASE_BRANCH_SHA]: ["release/0.3"],
  };
  return {
    async branchesContaining(sha) {
      return branches[sha] ?? [];
    },
    async manifestVersion() {
      return manifest;
    },
    async registry() {
      return { versions: new Set(versions), latest };
    },
    async tagCommit(tag) {
      return tags[tag] ?? null;
    },
  };
}

/** An io whose every read fails the test, for refusals that must come first. */
function untouchedIo(reason) {
  return new Proxy(
    {},
    {
      get(_, method) {
        throw new Error(`read ${String(method)} ${reason}`);
      },
    },
  );
}

function refusal(pattern) {
  return (error) => {
    assert.ok(error instanceof ReleaseTagError, error);
    assert.match(error.message, pattern);
    return true;
  };
}

test("a patch tag on main publishes to latest", async () => {
  const result = await checkRelease(
    { tag: "v0.3.7", prerelease: false, sha: MAIN_SHA },
    fakeIo(),
  );

  assert.equal(result.version, "0.3.7");
  assert.equal(result.distTag, "latest");
  assert.match(result.summary, /supervision 0\.3\.7 to npm `latest`/);
});

test("a prerelease tag publishes to next from main or a release branch", async () => {
  for (const sha of [MAIN_SHA, RELEASE_BRANCH_SHA]) {
    const result = await checkRelease(
      { tag: "v0.3.7-rc.1", prerelease: true, sha },
      fakeIo(),
    );

    assert.equal(result.version, "0.3.7-rc.1");
    assert.equal(result.distTag, "next");
  }
});

test("the first release of a minor publishes once the manifest is at that minor", async () => {
  const result = await checkRelease(
    { tag: "v0.4.0", prerelease: false, sha: MAIN_SHA },
    fakeIo({ manifest: "0.4.0" }),
  );

  assert.equal(result.version, "0.4.0");
  assert.equal(result.distTag, "latest");
});

test("a tag that is not v<semver> is refused before git or npm is read", async () => {
  const untouched = untouchedIo("for a malformed tag");

  for (const tag of [
    "0.3.7",
    "v0.3",
    "v0.3.7+build.1",
    "v0.3.7-rc.1+build.1",
    "v01.3.7",
    "v0.3.7-rc.01",
    "v0.3.7-",
    "release-0.3.7",
    "v0.3.7 ",
  ]) {
    await assert.rejects(
      checkRelease({ tag, prerelease: false, sha: MAIN_SHA }, untouched),
      refusal(/is not v<major>\.<minor>\.<patch>/),
      tag,
    );
  }
});

test("the pre-release checkbox has to agree with the version", async () => {
  await assert.rejects(
    checkRelease({ tag: "v0.3.7", prerelease: true, sha: MAIN_SHA }, fakeIo()),
    refusal(/marked as a pre-release but its version has no -prerelease/),
  );
  await assert.rejects(
    checkRelease(
      { tag: "v0.3.7-rc.1", prerelease: false, sha: MAIN_SHA },
      fakeIo(),
    ),
    refusal(/is a prerelease version but the release is not marked/),
  );
});

test("a stable tag has to be on main", async () => {
  for (const sha of [BRANCH_SHA, RELEASE_BRANCH_SHA]) {
    await assert.rejects(
      checkRelease({ tag: "v0.3.7", prerelease: false, sha }, fakeIo()),
      refusal(/which is not on main/),
    );
  }
});

test("a prerelease tag has to be on main or a release branch", async () => {
  await assert.rejects(
    checkRelease(
      { tag: "v0.3.7-rc.1", prerelease: true, sha: BRANCH_SHA },
      fakeIo(),
    ),
    refusal(/on neither main nor a release\/\* branch/),
  );
});

test("a new minor or major waits for its pull request", async () => {
  for (const [tag, prerelease] of [
    ["v0.4.0", false],
    ["v1.0.0", false],
    ["v0.4.0-rc.1", true],
    ["v0.2.18", false],
  ]) {
    await assert.rejects(
      checkRelease({ tag, prerelease, sha: MAIN_SHA }, fakeIo()),
      refusal(
        /A minor or major release first needs its pull request with the migration guide, the docs version line and the manifest at \d+\.\d+\.0/,
      ),
      tag,
    );
  }
});

test("a version npm already has is refused", async () => {
  await assert.rejects(
    checkRelease({ tag: "v0.3.6", prerelease: false, sha: MAIN_SHA }, fakeIo()),
    refusal(/supervision 0\.3\.6 is already on npm/),
  );
  await assert.rejects(
    checkRelease(
      { tag: "v0.2.17-release-race.0", prerelease: true, sha: MAIN_SHA },
      fakeIo({ manifest: "0.2.17" }),
    ),
    refusal(/supervision 0\.2\.17-release-race\.0 is already on npm/),
  );
});

test("latest never moves backwards", async () => {
  await assert.rejects(
    checkRelease(
      { tag: "v0.3.3", prerelease: false, sha: MAIN_SHA },
      fakeIo({ versions: ["0.3.4", "0.3.6"] }),
    ),
    refusal(/v0\.3\.3 is not newer than 0\.3\.6, npm's latest/),
  );

  // A prerelease goes to next, which may move anywhere.
  const result = await checkRelease(
    { tag: "v0.3.3-rc.1", prerelease: true, sha: MAIN_SHA },
    fakeIo(),
  );
  assert.equal(result.distTag, "next");
});

test("SemVer precedence orders prereleases before their release", () => {
  const ordered = [
    "0.2.17-release-race.0",
    "0.2.17",
    "0.3.0-alpha",
    "0.3.0-alpha.1",
    "0.3.0-alpha.beta",
    "0.3.0-beta.2",
    "0.3.0-beta.11",
    "0.3.0-rc.1",
    "0.3.0",
    "0.3.6",
    "0.3.10",
    "1.0.0",
  ];

  assert.deepEqual([...ordered].reverse().sort(compareVersions), ordered);
  assert.equal(compareVersions("0.3.6", "0.3.6"), 0);
});

test("a dry run can assume npm lacks a version, latest included", () => {
  const registry = {
    versions: new Set(["0.3.4", "0.3.5", "0.3.6", "0.3.7-rc.1"]),
    latest: "0.3.6",
  };

  assert.equal(assumeUnpublished(registry, []), registry);
  assert.deepEqual(assumeUnpublished(registry, ["0.3.6"]), {
    versions: new Set(["0.3.4", "0.3.5", "0.3.7-rc.1"]),
    latest: "0.3.5",
  });
  assert.deepEqual(assumeUnpublished(registry, ["0.3.5"]).latest, "0.3.6");
});

test("parseReleaseTag reads the version parts", () => {
  assert.deepEqual(parseReleaseTag("v0.3.7-rc.1"), {
    version: "0.3.7-rc.1",
    major: 0,
    minor: 3,
    patch: 7,
    prerelease: "rc.1",
  });
});

function runScript(args, env = {}) {
  return spawnSync(
    process.execPath,
    [path.join(import.meta.dirname, "release-tag.mjs"), ...args],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        GITHUB_ACTIONS: "",
        GITHUB_OUTPUT: "",
        GITHUB_STEP_SUMMARY: "",
        ...env,
      },
    },
  );
}

test("outside Actions the script only runs as a dry run", () => {
  const plain = runScript([]);
  assert.equal(plain.status, 1);
  assert.match(plain.stdout, /^::error::Outside GitHub Actions/m);

  for (const args of [["--tag", "v0.3.7"], ["--manual"]]) {
    const flagged = runScript(args);
    assert.equal(flagged.status, 1);
    assert.match(
      flagged.stdout,
      /^::error::--tag, --prerelease, --manual, --dist-tag, --sha and --assume-unpublished need --dry-run\./m,
    );
  }

  const untagged = runScript(["--dry-run"]);
  assert.equal(untagged.status, 1);
  assert.match(untagged.stdout, /^::error::A dry run needs --tag/m);
});

test("in Actions a malformed tag fails with one error line", () => {
  const result = runScript([], {
    GITHUB_ACTIONS: "true",
    RELEASE_EVENT: "release",
    RELEASE_TAG: "v0.3.7+build.1",
    RELEASE_PRERELEASE: "false",
  });

  assert.equal(result.status, 1);
  assert.equal(result.stdout.trim().split("\n").length, 1);
  assert.match(result.stdout, /^::error::The release tag "v0\.3\.7\+build\.1"/);
});

/** A manual run's request: the tag is v and the manifest's version at `sha`. */
function manualRun(version, { next = false, sha = MAIN_SHA } = {}) {
  return { tag: `v${version}`, prerelease: next, sha, manual: true };
}

/** A refusal for a manual run, which has no release to delete. */
function manualRefusal(pattern) {
  return (error) => {
    refusal(pattern)(error);
    assert.doesNotMatch(
      error.message,
      /delete this release|Delete this release/,
    );
    return true;
  };
}

test("a manual run publishes the manifest's version from main to latest", async () => {
  const result = await checkRelease(
    manualRun("0.3.7"),
    fakeIo({ manifest: "0.3.7" }),
  );

  assert.equal(result.version, "0.3.7");
  assert.equal(result.distTag, "latest");
  assert.match(
    result.summary,
    /supervision 0\.3\.7 to npm `latest` from packages\/web\/package\.json at aaaaaaa, then tagging it v0\.3\.7 with a GitHub release\./,
  );
});

test("a manual next run publishes a prerelease manifest from main or a release branch", async () => {
  for (const sha of [MAIN_SHA, RELEASE_BRANCH_SHA]) {
    const result = await checkRelease(
      manualRun("0.4.0-next.0", { next: true, sha }),
      fakeIo({ manifest: "0.4.0-next.0" }),
    );

    assert.equal(result.version, "0.4.0-next.0");
    assert.equal(result.distTag, "next");
    assert.doesNotMatch(result.summary, /tagging/);
  }
});

test("a manual run whose manifest is not a publishable version blames the manifest", async () => {
  await assert.rejects(
    checkRelease(
      manualRun("0.3.7+build.1"),
      untouchedIo("for a malformed manifest version"),
    ),
    manualRefusal(
      /version in packages\/web\/package\.json at aaaaaaa as the tag "v0\.3\.7\+build\.1", which is not v<major>\.<minor>\.<patch>/,
    ),
  );
});

test("a manual run's dist-tag has to agree with the manifest's version", async () => {
  await assert.rejects(
    checkRelease(
      manualRun("0.3.7", { next: true }),
      fakeIo({ manifest: "0.3.7" }),
    ),
    manualRefusal(/is 0\.3\.7, a stable version, but this run selected next/),
  );
  await assert.rejects(
    checkRelease(
      manualRun("0.3.7-next.0"),
      fakeIo({ manifest: "0.3.7-next.0" }),
    ),
    manualRefusal(
      /is 0\.3\.7-next\.0, a prerelease version, but this run selected latest/,
    ),
  );
});

test("a manual run refuses a tag that already exists on another commit, before reading branches or npm", async () => {
  const tagged = new Proxy(
    {},
    {
      get(_, method) {
        if (method === "tagCommit") return async () => BRANCH_SHA;
        throw new Error(
          `read ${String(method)} once the tag is known to exist elsewhere`,
        );
      },
    },
  );

  await assert.rejects(
    checkRelease(manualRun("0.3.7"), tagged),
    manualRefusal(
      /v0\.3\.7 already points at bbbbbbb, not at aaaaaaa, and a release tag never moves/,
    ),
  );
});

test("a manual run may find its tag already on the commit it publishes", async () => {
  const result = await checkRelease(
    manualRun("0.3.7"),
    fakeIo({ manifest: "0.3.7", tags: { "v0.3.7": MAIN_SHA } }),
  );

  assert.equal(result.version, "0.3.7");
});

test("a manual latest run has to start on main, and a next run on main or a release branch", async () => {
  for (const sha of [BRANCH_SHA, RELEASE_BRANCH_SHA]) {
    await assert.rejects(
      checkRelease(manualRun("0.3.7", { sha }), fakeIo({ manifest: "0.3.7" })),
      manualRefusal(/This run is at \w{7}, which is not on main/),
    );
  }
  await assert.rejects(
    checkRelease(
      manualRun("0.3.7-next.0", { next: true, sha: BRANCH_SHA }),
      fakeIo({ manifest: "0.3.7-next.0" }),
    ),
    manualRefusal(/which is on neither main nor a release\/\* branch/),
  );
});

test("a manual run publishes exactly the manifest's version", async () => {
  await assert.rejects(
    checkRelease(manualRun("0.3.8"), fakeIo({ manifest: "0.3.7" })),
    manualRefusal(
      /This run was asked to publish 0\.3\.8, but packages\/web\/package\.json at aaaaaaa is 0\.3\.7/,
    ),
  );
});

test("a manual run refuses a version npm already has", async () => {
  await assert.rejects(
    checkRelease(manualRun("0.3.6"), fakeIo()),
    manualRefusal(
      /supervision 0\.3\.6 is already on npm[\s\S]*see Recovery in docs\/internal\/npm-release\.md/,
    ),
  );
});

test("a manual run behind versions that releases published is refused", async () => {
  // The manifest still names an old patch while releases moved npm ahead.
  await assert.rejects(
    checkRelease(
      manualRun("0.3.7"),
      fakeIo({
        manifest: "0.3.7",
        versions: ["0.3.6", "0.3.8"],
        latest: "0.3.8",
      }),
    ),
    manualRefusal(/0\.3\.7, the version in .* is not newer than 0\.3\.8/),
  );
});

test("a release of a version a manual run already published is refused", async () => {
  await assert.rejects(
    checkRelease(
      { tag: "v0.3.7", prerelease: false, sha: MAIN_SHA },
      fakeIo({ manifest: "0.3.7", versions: ["0.3.6", "0.3.7"] }),
    ),
    refusal(/If a manual run of this workflow .* published it/),
  );
});

test("a manual dry run takes --dist-tag, not --tag or --prerelease", () => {
  for (const args of [
    ["--dry-run", "--manual", "--tag", "v0.3.7"],
    ["--dry-run", "--manual", "--prerelease"],
  ]) {
    const result = runScript(args);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^::error::--manual reads the version from/m);
  }

  const wrongTag = runScript(["--dry-run", "--manual", "--dist-tag", "beta"]);
  assert.equal(wrongTag.status, 1);
  assert.match(wrongTag.stdout, /^::error::--dist-tag is latest or next/m);

  const unpaired = runScript([
    "--dry-run",
    "--tag",
    "v0.3.7",
    "--dist-tag",
    "next",
  ]);
  assert.equal(unpaired.status, 1);
  assert.match(unpaired.stdout, /^::error::--dist-tag needs --manual/m);
});

test("in Actions the workflow event selects the mode", () => {
  for (const event of [undefined, "push"]) {
    const result = runScript([], {
      GITHUB_ACTIONS: "true",
      ...(event ? { RELEASE_EVENT: event } : {}),
      RELEASE_TAG: "v0.3.7",
      RELEASE_PRERELEASE: "false",
    });

    assert.equal(result.status, 1);
    assert.match(
      result.stdout,
      /^::error::RELEASE_EVENT must be release or workflow_dispatch/m,
    );
  }
});

test("in Actions a manual run has to check out the commit it was started on", () => {
  const result = runScript([], {
    GITHUB_ACTIONS: "true",
    RELEASE_EVENT: "workflow_dispatch",
    RELEASE_TAG: "v0.3.7",
    RELEASE_PRERELEASE: "false",
    GITHUB_SHA: "0".repeat(40),
  });

  assert.equal(result.status, 1);
  assert.match(
    result.stdout,
    /^::error::The checkout is at \w{7} but this run was started on 0000000; the workflow has to check out github\.sha\./m,
  );
});
