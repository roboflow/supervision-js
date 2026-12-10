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

/** Each step's text, in order, with its name. */
function steps(workflow) {
  return workflow
    .split(/\n(?= {6}- )/)
    .slice(1)
    .map((text) => ({ name: /name: (.+)/.exec(text)?.[1] ?? "", text }));
}

function step(workflow, name) {
  const found = steps(workflow).find((candidate) => candidate.name === name);
  assert.ok(found, `publish-npm.yml must have the step "${name}"`);
  return found.text;
}

test("publishing a GitHub release, and nothing else, starts a publish", async () => {
  const workflow = await readFile(workflowPath, "utf8");

  assert.equal(
    topLevel(workflow, "on"),
    "on:\n  release:\n    types: [published]\n\n",
  );
  assert.doesNotMatch(workflow, /workflow_dispatch|^\s+push:|inputs\./m);
});

test("one GitHub-hosted publish job, whose only write permission is its OIDC token", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const jobs = topLevel(workflow, "jobs");

  assert.deepEqual(
    [...jobs.matchAll(/^ {2}([\w-]+):\n/gm)].map((match) => match[1]),
    ["publish"],
  );
  assert.match(jobs, /\n {4}runs-on: ubuntu-latest\n/);
  assert.equal(
    topLevel(workflow, "permissions"),
    "permissions:\n  contents: read\n\n",
  );
  assert.match(
    jobs,
    /\n {4}permissions:\n {6}contents: read\n {6}id-token: write\n {4}environment:\n {6}name: npm-publish\n/,
  );
  assert.deepEqual(
    [...workflow.matchAll(/^ *([\w-]+): write$/gm)].map((match) => match[1]),
    ["id-token"],
  );
  assert.equal(
    topLevel(workflow, "concurrency"),
    "concurrency:\n  group: npm-publish\n  cancel-in-progress: false\n\n",
  );
  assert.doesNotMatch(
    workflow,
    /secrets\.|NPM_TOKEN|NODE_AUTH_TOKEN|create-github-app-token/,
  );
});

test("the job checks out the release tag with full history and no token", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const checkout = step(workflow, "Check out the release tag");

  assert.match(checkout, /uses: actions\/checkout@/);
  assert.match(
    checkout,
    /ref: refs\/tags\/\$\{\{ github\.event\.release\.tag_name \}\}\n/,
  );
  assert.match(checkout, /fetch-depth: 0\n/);
  assert.match(checkout, /persist-credentials: false\n/);
  assert.equal(workflow.match(/uses: actions\/checkout@/g)?.length, 1);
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
  assert.ok(runs >= 8, `expected the workflow's run steps, found ${runs}`);
});

test("the tag is checked before anything installs, and stamped only after verify", async () => {
  const workflow = await readFile(workflowPath, "utf8");

  assert.deepEqual(
    steps(workflow).map((candidate) => candidate.name),
    [
      "Check out the release tag",
      "Set up Node.js",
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

  const guard = step(workflow, "Check the release tag");
  assert.match(guard, /id: release\n/);
  assert.match(
    guard,
    /RELEASE_TAG: \$\{\{ github\.event\.release\.tag_name \}\}\n/,
  );
  assert.match(
    guard,
    /RELEASE_PRERELEASE: \$\{\{ github\.event\.release\.prerelease \}\}\n/,
  );
  assert.match(guard, /run: node tools\/release-tag\.mjs\n/);

  assert.match(
    step(workflow, "Stamp the release version"),
    /VERSION: \$\{\{ steps\.release\.outputs\.version \}\}\n[\s\S]*run: npm version "\$\{VERSION\}" --no-git-tag-version --allow-same-version --workspace packages\/web\n/,
  );
  for (const name of [
    "Publish generated tarball",
    "Verify published npm dist-tag",
  ]) {
    const text = step(workflow, name);
    assert.match(text, /VERSION: \$\{\{ steps\.release\.outputs\.version \}\}/);
    assert.match(
      text,
      /DIST_TAG: \$\{\{ steps\.release\.outputs\.dist_tag \}\}/,
    );
  }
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
