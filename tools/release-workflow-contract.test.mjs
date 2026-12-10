import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import test from "node:test";

const workflowPath = path.join(
  process.cwd(),
  ".github/workflows/publish-npm.yml",
);

/** The text of one top-level key, up to the next top-level key. */
function topLevel(workflow, key) {
  const match = new RegExp(`^${key}:.*\\n(?:(?: .*)?\\n)*`, "m").exec(workflow);
  assert.ok(match, `publish-npm.yml must have a top-level ${key}`);
  return match[0];
}

/** The names of the jobs, in order. */
function jobNames(workflow) {
  return [...topLevel(workflow, "jobs").matchAll(/^ {2}([\w-]+):\n/gm)].map(
    (match) => match[1],
  );
}

/** The text of one job, up to the next line indented less than its keys. */
function job(workflow, name) {
  const match = new RegExp(`^ {2}${name}:\\n(?:(?: {4}.*)?\\n)*`, "m").exec(
    topLevel(workflow, "jobs"),
  );
  assert.ok(match, `publish-npm.yml must have the job ${name}`);
  return match[0];
}

/** Each step's text in a job, in order, with its name. */
function steps(jobText) {
  return jobText
    .split(/\n(?= {6}- )/)
    .slice(1)
    .map((text) => ({ name: /name: (.+)/.exec(text)?.[1] ?? "", text }));
}

function step(jobText, name) {
  const found = steps(jobText).find((candidate) => candidate.name === name);
  assert.ok(found, `publish-npm.yml must have the step "${name}"`);
  return found.text;
}

/** The permissions a text grants write access to, in order. */
function writes(text) {
  return [...text.matchAll(/^ *([\w-]+): write$/gm)].map((match) => match[1]);
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

test("a published GitHub release or a manual run starts a publish, and nothing else", async () => {
  const workflow = await readFile(workflowPath, "utf8");

  assert.equal(
    topLevel(workflow, "on"),
    [
      "on:",
      "  release:",
      "    types: [published]",
      "  workflow_dispatch:",
      "    inputs:",
      "      dist_tag:",
      "        description: Select latest for a stable release; use next only for an explicit prerelease or canary.",
      "        required: true",
      "        default: latest",
      "        type: choice",
      "        options:",
      "          - next",
      "          - latest",
      "",
      "",
    ].join("\n"),
  );
  assert.deepEqual(
    [...new Set(workflow.match(/\binputs\.[\w-]+/g))],
    ["inputs.dist_tag"],
  );
});

test("a manual run publishes from main, or from a release branch to next", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const gate = [
    "github.event_name == 'release' ||",
    "(github.event_name == 'workflow_dispatch' &&",
    "(github.ref == 'refs/heads/main' ||",
    "(startsWith(github.ref, 'refs/heads/release/') && inputs.dist_tag == 'next')))",
  ];

  assert.match(
    job(workflow, "publish"),
    new RegExp(
      `\\n {4}if: >-\\n${gate
        .map((line) => ` {6}${escapeRegExp(line)}\\n`)
        .join("")} {4}name: `,
    ),
  );

  const release = job(workflow, "github-release");
  assert.match(release, /\n {4}needs: publish\n/);
  assert.match(
    release,
    /\n {4}if: github\.event_name == 'workflow_dispatch' && inputs\.dist_tag == 'latest'\n/,
  );
});

test("GitHub-hosted jobs: only publish gets an OIDC token, and only the manual release job writes contents", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const publish = job(workflow, "publish");
  const release = job(workflow, "github-release");

  assert.deepEqual(jobNames(workflow), ["publish", "github-release"]);
  // npm attaches provenance only to packages published from GitHub-hosted runners.
  assert.deepEqual(workflow.match(/runs-on: .*/g), [
    "runs-on: ubuntu-latest",
    "runs-on: ubuntu-latest",
  ]);
  assert.match(publish, /\n {4}runs-on: ubuntu-latest\n/);
  assert.match(release, /\n {4}runs-on: ubuntu-latest\n/);

  assert.equal(
    topLevel(workflow, "permissions"),
    "permissions:\n  contents: read\n\n",
  );
  assert.match(
    publish,
    /\n {4}permissions:\n {6}contents: read\n {6}id-token: write\n {4}environment:\n {6}name: npm-publish\n/,
  );
  assert.match(
    release,
    /\n {4}permissions:\n {6}contents: write\n {4}steps:\n/,
  );
  assert.deepEqual(writes(publish), ["id-token"]);
  assert.deepEqual(writes(release), ["contents"]);
  assert.deepEqual(writes(workflow), ["id-token", "contents"]);

  assert.equal(
    topLevel(workflow, "concurrency"),
    "concurrency:\n  group: npm-publish\n  cancel-in-progress: false\n\n",
  );
  assert.doesNotMatch(
    workflow,
    /secrets\.|NPM_TOKEN|NODE_AUTH_TOKEN|create-github-app-token/,
  );
  assert.doesNotMatch(publish, /github\.token|GH_TOKEN/);
});

test("each job checks out its commit with full history and no persisted token", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const checkout = step(
    job(workflow, "publish"),
    "Check out the commit to publish",
  );
  const releaseCheckout = step(
    job(workflow, "github-release"),
    "Check out published source",
  );

  assert.match(checkout, /uses: actions\/checkout@/);
  // A release publishes its tag; a manual run, the commit it started on.
  assert.match(
    checkout,
    /\n {10}ref: \$\{\{ github\.event_name == 'release' && format\('refs\/tags\/\{0\}', github\.event\.release\.tag_name\) \|\| github\.sha \}\}\n/,
  );
  assert.match(releaseCheckout, /uses: actions\/checkout@/);
  assert.match(releaseCheckout, /\n {10}ref: \$\{\{ github\.sha \}\}\n/);
  for (const text of [checkout, releaseCheckout]) {
    assert.match(text, /fetch-depth: 0\n/);
    assert.match(text, /persist-credentials: false\n/);
  }
  assert.equal(workflow.match(/uses: actions\/checkout@/g)?.length, 2);
  assert.equal(workflow.match(/persist-credentials:/g)?.length, 2);
});

test("expressions reach shell steps through env, never inside run", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const lines = workflow.split("\n");
  let runs = 0;

  lines.forEach((line, index) => {
    const run = /^( *)(?:- )?run: ?(.*)$/.exec(line);
    if (!run) return;
    runs += 1;
    const indent = run[1].length;
    const script = [run[2]];
    for (const next of lines.slice(index + 1)) {
      if (next.trim() !== "" && next.search(/\S/) <= indent) break;
      script.push(next);
    }
    assert.doesNotMatch(
      script.join("\n"),
      /\$\{\{/,
      `line ${index + 1}: pass the value through env, not \${{ }} inside run`,
    );
  });
  assert.ok(runs >= 11, `expected the workflow's run steps, found ${runs}`);
});

test("the version is checked before anything installs, and stamped only after verify", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const publish = job(workflow, "publish");

  assert.deepEqual(
    steps(publish).map((candidate) => candidate.name),
    [
      "Check out the commit to publish",
      "Set up Node.js",
      "Read the manifest version",
      "Check the release tag",
      "Install dependencies",
      "Verify repository",
      "Stamp the release version",
      "Build portable tarball",
      "Smoke-test clean consumer",
      "Publish generated tarball",
      "Verify published npm dist-tag",
    ],
  );

  // A manual run is checked as the release v<manifest version> would be.
  const manifest = step(publish, "Read the manifest version");
  assert.match(manifest, /id: manifest\n/);
  assert.match(manifest, /if: github\.event_name == 'workflow_dispatch'\n/);
  assert.match(
    manifest,
    /run: echo "tag=v\$\(node -p "require\('\.\/packages\/web\/package\.json'\)\.version"\)" >> "\$\{GITHUB_OUTPUT\}"\n/,
  );

  const guard = step(publish, "Check the release tag");
  assert.match(guard, /id: release\n/);
  assert.doesNotMatch(guard, /\n {8}if:/);
  assert.match(guard, /RELEASE_EVENT: \$\{\{ github\.event_name \}\}\n/);
  assert.match(
    guard,
    /RELEASE_TAG: \$\{\{ github\.event_name == 'release' && github\.event\.release\.tag_name \|\| steps\.manifest\.outputs\.tag \}\}\n/,
  );
  assert.match(
    guard,
    /RELEASE_PRERELEASE: \$\{\{ github\.event\.release\.prerelease == true \|\| inputs\.dist_tag == 'next' \}\}\n/,
  );
  assert.match(guard, /run: node tools\/release-tag\.mjs\n/);

  assert.match(
    step(publish, "Stamp the release version"),
    /VERSION: \$\{\{ steps\.release\.outputs\.version \}\}\n[\s\S]*run: npm version "\$\{VERSION\}" --no-git-tag-version --allow-same-version --workspace packages\/web\n/,
  );
  for (const name of [
    "Publish generated tarball",
    "Verify published npm dist-tag",
  ]) {
    const text = step(publish, name);
    assert.match(text, /VERSION: \$\{\{ steps\.release\.outputs\.version \}\}/);
    assert.match(
      text,
      /DIST_TAG: \$\{\{ steps\.release\.outputs\.dist_tag \}\}/,
    );
  }
});

test("a manual latest run tags the published commit and creates its release with GITHUB_TOKEN", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const release = job(workflow, "github-release");

  assert.match(
    job(workflow, "publish"),
    /\n {4}outputs:\n {6}version: \$\{\{ steps\.release\.outputs\.version \}\}\n/,
  );
  assert.deepEqual(
    steps(release).map((candidate) => candidate.name),
    [
      "Check out published source",
      "Create or verify release tag",
      "Create GitHub Release",
    ],
  );

  for (const name of [
    "Create or verify release tag",
    "Create GitHub Release",
  ]) {
    const text = step(release, name);
    // A release GITHUB_TOKEN creates starts no workflow run, so it cannot
    // publish the version a second time.
    assert.match(text, /GH_TOKEN: \$\{\{ github\.token \}\}\n/);
    assert.match(
      text,
      /VERSION: \$\{\{ needs\.publish\.outputs\.version \}\}\n/,
    );
  }

  const tag = step(release, "Create or verify release tag");
  assert.match(tag, /if \[\[ -z "\$\{VERSION\}" \]\]; then/);
  assert.match(tag, /tag="v\$\{VERSION\}"/);
  assert.match(
    tag,
    /if \[\[ "\$\{tag_sha\}" != "\$\{release_sha\}" \]\]; then/,
  );
  assert.match(
    tag,
    /git tag --annotate "\$\{tag\}" "\$\{release_sha\}" --message "supervision \$\{tag\}"/,
  );
  assert.match(tag, /git push origin "refs\/tags\/\$\{tag\}"/);

  const create = step(release, "Create GitHub Release");
  assert.match(
    create,
    /if gh release view "\$\{tag\}" >\/dev\/null 2>&1; then/,
  );
  assert.match(create, /gh release create "\$\{tag\}" \\\n/);
});

test("npm publish waits for the selected dist-tag to propagate", async () => {
  const workflow = await readFile(workflowPath, "utf8");

  assert.match(workflow, /attempts=60/);
  assert.match(workflow, /for attempt in \$\(seq 1 "\$\{attempts\}"\); do/);
  assert.match(
    workflow,
    /npm view "supervision@\$\{DIST_TAG\}" version 2>\/dev\/null \|\| true/,
  );
  assert.match(workflow, /sleep 5/);
  assert.match(
    workflow,
    /did not resolve to \$\{version\} after \$\(\(attempts \* 5\)\) seconds/,
  );
  assert.match(
    workflow,
    /IS published; only the \$\{DIST_TAG\} tag read lagged/,
  );
});

test("the release publishes the one package this repository ships", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const publishes = workflow.match(/^ *npm publish /gm) ?? [];

  assert.equal(
    publishes.length,
    1,
    "A second publish step would need its own ordering, dist-tag verification and recovery path",
  );
  assert.match(workflow, /archives=\(artifacts\/supervision-\*\.tgz\)/);
  assert.match(
    workflow,
    /"\$\{archives\[0\]\}" != "artifacts\/supervision-\$\{VERSION\}\.tgz"/,
  );
  assert.match(
    workflow,
    /npm publish "\.\/\$\{archives\[0\]\}" --access public --tag "\$\{DIST_TAG\}"/,
  );
  assert.doesNotMatch(
    workflow,
    /supervision-js-web-video-engine/,
    "The video engine ships as a subpath of supervision and has no release of its own",
  );
});
