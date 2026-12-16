/**
 * Verifies the packed `supervision-js-trackers` tarball from outside the
 * monorepo: the archive ships only its build, README, license, and manifest,
 * declares no runtime dependencies, and a clean consumer in the OS temp
 * directory can both `import` and `require()` the four tracker factories.
 *
 * Requires `npm run trackers:pack` to have produced the archive in
 * `artifacts/trackers/`. `.github/workflows/publish-trackers.yml` publishes
 * the archive this suite checks.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const packageName = "supervision-js-trackers";
const artifactsDir = path.join(rootDir, "artifacts/trackers");
const factories = [
  "createSortTracker",
  "createByteTrackTracker",
  "createCBIoUTracker",
  "createOCSortTracker",
];

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, shell: false, stdio: "pipe" });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed with status ${result.status}\n${result.stdout ?? ""}${result.stderr ?? ""}`,
    );
  }

  return String(result.stdout ?? "");
}

function listFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);

    return entry.isDirectory() ? listFiles(entryPath) : [entryPath];
  });
}

function resolveTarballPath() {
  const archives = existsSync(artifactsDir)
    ? readdirSync(artifactsDir).filter((entry) =>
        new RegExp(`^${packageName}-.*\\.tgz$`).test(entry),
      )
    : [];

  assert.equal(
    archives.length,
    1,
    `Expected exactly one ${packageName} tarball in ${artifactsDir}; run "npm run trackers:pack" first`,
  );

  return path.join(artifactsDir, archives[0]);
}

// Every factory must give one detection, seen on two frames, one tracker ID.
const consumerCheck = (load) => `
${load}
const names = ${JSON.stringify(factories)};
for (const name of names) {
  if (typeof trackers[name] !== "function") {
    throw new Error(name + " is not exported");
  }
  const tracker = trackers[name]({ minimumConsecutiveFrames: 1 });
  const detection = (x) => [{ detectionIndex: 0, confidence: 0.9, rect: { x, y: 10, width: 40, height: 80 } }];
  tracker.update(detection(10), 0);
  const { assignments } = tracker.update(detection(12), 1);
  if (assignments.length !== 1 || assignments[0].detectionIndex !== 0) {
    throw new Error(name + " did not track the detection: " + JSON.stringify(assignments));
  }
}
console.log("ok");
`;

const tarballPath = resolveTarballPath();

let extractedDir;
let consumerDir;

before(() => {
  extractedDir = mkdtempSync(path.join(tmpdir(), "supervision-js-trackers-"));
  run("tar", [
    "-xzf",
    tarballPath,
    "-C",
    extractedDir,
    "--strip-components",
    "1",
  ]);

  consumerDir = mkdtempSync(
    path.join(tmpdir(), "supervision-js-trackers-consumer-"),
  );
  writeFileSync(
    path.join(consumerDir, "package.json"),
    `${JSON.stringify({ name: "trackers-consumer", version: "0.0.0", private: true }, null, 2)}\n`,
  );
  run("npm", ["install", tarballPath, "--no-audit", "--no-fund"], consumerDir);
});

after(() => {
  for (const directory of [extractedDir, consumerDir]) {
    if (directory) {
      rmSync(directory, { force: true, recursive: true });
    }
  }
});

test("tarball ships only the build, README, license, and manifest", () => {
  const files = listFiles(extractedDir).map((file) =>
    path.relative(extractedDir, file).split(path.sep).join("/"),
  );

  assert.deepEqual(
    files.filter(
      (file) =>
        !["package.json", "README.md", "LICENSE"].includes(file) &&
        !file.startsWith("dist/"),
    ),
    [],
  );

  for (const entry of ["dist/index.js", "dist/index.d.ts", "LICENSE"]) {
    assert.ok(files.includes(entry), `Expected ${entry} in the tarball`);
  }
});

test("manifest is public, ESM, and dependency-free", () => {
  const manifest = JSON.parse(
    readFileSync(path.join(extractedDir, "package.json"), "utf8"),
  );

  assert.equal(manifest.name, packageName);
  assert.notEqual(manifest.private, true);
  assert.equal(manifest.type, "module");
  assert.equal(manifest.sideEffects, false);
  assert.deepEqual(manifest.exports["."], {
    types: "./dist/index.d.ts",
    import: "./dist/index.js",
    // require(esm) resolves through `default`, so CommonJS consumers on
    // Node.js 20.19+ (and Jest's resolver) need it alongside `import`.
    default: "./dist/index.js",
  });

  for (const field of [
    "dependencies",
    "peerDependencies",
    "optionalDependencies",
    "bundleDependencies",
  ]) {
    assert.equal(
      Object.keys(manifest[field] ?? {}).length,
      0,
      `${packageName} must have no ${field}`,
    );
  }
});

test("built JavaScript imports nothing", () => {
  const index = readFileSync(path.join(extractedDir, "dist/index.js"), "utf8");

  assert.doesNotMatch(index, /^\s*import\s/m);
  assert.doesNotMatch(index, /\brequire\s*\(/);
});

test("a clean ESM consumer imports the four trackers", () => {
  const script = path.join(consumerDir, "check.mjs");

  writeFileSync(
    script,
    consumerCheck(`import * as trackers from "${packageName}";`),
  );
  assert.equal(run(process.execPath, [script], consumerDir).trim(), "ok");
});

test("a clean CommonJS consumer requires the four trackers", (context) => {
  const [major, minor] = process.versions.node.split(".").map(Number);

  // require(esm) is unflagged from Node.js 20.19 and 22.12, and on 23+.
  const hasRequireEsm =
    major >= 23 ||
    (major === 22 && minor >= 12) ||
    (major === 20 && minor >= 19);

  if (!hasRequireEsm) {
    context.skip(`require(esm) is not available on Node.js ${process.version}`);
    return;
  }

  const script = path.join(consumerDir, "check.cjs");

  writeFileSync(
    script,
    consumerCheck(`const trackers = require("${packageName}");`),
  );
  assert.equal(run(process.execPath, [script], consumerDir).trim(), "ok");
});

test("a NodeNext TypeScript consumer type-checks the declarations", () => {
  // NodeNext needs extensions on every relative specifier the declarations keep.
  const source = path.join(consumerDir, "check-types.mts");
  writeFileSync(
    source,
    [
      `import { createCBIoUTracker, type TrackerUpdate } from "${packageName}";`,
      "const update: TrackerUpdate = createCBIoUTracker().update([], 0);",
      "export default update;",
      "",
    ].join("\n"),
  );
  run(
    process.execPath,
    [
      path.join(rootDir, "node_modules/typescript/bin/tsc"),
      "--noEmit",
      "--strict",
      "--module",
      "nodenext",
      "--moduleResolution",
      "nodenext",
      "--skipLibCheck",
      "false",
      source,
    ],
    consumerDir,
  );
});
