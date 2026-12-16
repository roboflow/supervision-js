# npm Release Operations

This repository publishes two public packages:

- `supervision`, the browser package, which most of this document covers;
- `supervision-js-trackers`, the dependency-free tracking engines, on its own
  version line and through its own workflow. See
  [Trackers Package](#trackers-package).

The root workspace, `supervision-js-core`, `supervision-js-web-video-engine`,
and `supervision-js-react-native` remain private. Core still compiles the
tracker workspace into its own build, and the web video engine is staged into
the browser package's `dist`, so `supervision` installs neither as a separate
package.

`supervision` is published as the portable tarball assembled by
`tools/pack-web-tarball.mjs`; it embeds the private core package without
exposing the workspace-relative `file:../core` dependency, and carries the video
engine under the `supervision/web-video-engine` subpaths.

## Release Boundary

Never publish from `packages/web` directly. A release publishes exactly one
generated file:

```text
artifacts/supervision-<version>.tgz
```

`.github/workflows/publish-npm.yml` recreates and independently validates that
artifact before publishing it. It runs in two ways, and both pass the same
checks:

- **From a GitHub Release.** Publishing a release publishes its tag: the
  release `v<version>` publishes `<version>`. A release marked as a pre-release
  publishes to the `next` dist-tag. Any other release publishes to `latest`, the
  version `npm install supervision` resolves. Promoting a pre-release to a full
  release later does not publish again. GitHub runs the workflow as it is at the
  tagged commit, so a tag on a commit from before this workflow existed
  publishes nothing.
- **From a manual run.** Running **Publish npm package** by hand publishes the
  version `packages/web/package.json` carries at the commit the run starts on,
  to the dist-tag the run selects: `latest` from `main`, or `next` from `main`
  or a `release/*` branch. After npm accepts a `latest` version, the run creates
  the annotated tag `v<version>` on that commit and its GitHub Release with
  generated notes. It creates them with `GITHUB_TOKEN`, and GitHub starts no
  workflow run for a release `GITHUB_TOKEN` creates, so that release does not
  publish a second time.

Either way the GitHub Release is the canonical GitHub record of a version, and
npm is the canonical installation source. The private workspaces have no
version of their own that anyone can install, and the `supervision-js-trackers`
version has no bearing on the `supervision` version.

|                              | From a GitHub Release             | From a manual run                                          |
| ---------------------------- | --------------------------------- | ---------------------------------------------------------- |
| The version comes from       | the release tag                   | `packages/web/package.json`, set by a prepare pull request |
| A patch needs a pull request | no                                | yes, the prepare pull request                              |
| The tag and GitHub Release   | exist before the run              | created by the run, for `latest`                           |
| Publishing to `next`         | a release marked as a pre-release | a run with `next`                                          |

## Where The Version Comes From

A GitHub Release takes the published version from its tag, not from the
manifest. `packages/web/package.json` on `main` carries the minor line: the next
release has its major and minor, and its patch only records the last version
someone set by hand. The workflow writes the tag's version into
`packages/web/package.json` and `package-lock.json` on the runner, after
`npm run verify` has passed on the tagged commit as it is, and packs that.
Nothing commits the stamped version back. A patch released this way therefore
needs no pull request, and the manifest on `main` usually names an older patch
than npm's `latest`.

A manual run publishes the manifest's version as it is, so a prepare pull
request sets that version before the run. The same stamping step runs and
changes nothing.

The docs toolbar in `docs/public/typedoc-icons.js` names either the minor line,
such as `0.3`, or the manifest's full version, as a prepare pull request may set
it; `npm run docs:check` accepts either one, and nothing else. A manifest
prerelease such as `X.Y.Z-next.N` also needs the toolbar's
`packageReleaseStatus` set to `next preview`. Prefer the minor line: a full
version goes stale as soon as a release publishes a later patch. Install
guidance names no patch: `npm install supervision`, or a range such as
`npm install supervision@^0.3.0` in a migration guide.

## Publication Access

The package name is `supervision`; the repository remains `supervision-js`. Keep
this ownership and security posture in place:

1. At least two active Roboflow maintainers have npm package access and two-factor
   authentication.
2. npm **Trusted publisher** points exactly to GitHub Actions organization
   `roboflow`, repository `supervision-js`, workflow `publish-npm.yml`, and
   environment `npm-publish` for the **npm publish** action.
3. GitHub's `npm-publish` environment has no required reviewers and no
   deployment policy, so publishing a release or starting a manual run
   publishes to npm right away. Anyone who can publish a release or run a
   workflow in this repository can publish to npm. For a two-person gate, add
   required reviewers to the environment: every publish, whichever way it
   starts, then waits for one of them to approve it. To limit who can create
   release tags, add a tag ruleset for `v*`. A deployment policy added to the
   environment has to allow tags matching `v*`, because a release's job runs
   on its tag, and the `main` and `release/*` branches, where manual runs
   start.
4. The `publish` job has **Contents: read** and **id-token: write**, and writes
   nothing to GitHub. Only a manual `latest` run has a second job,
   `github-release`, which uses GitHub Actions' automatic `GITHUB_TOKEN` with
   **Contents: write** to create the tag and the GitHub Release after npm
   accepts the version; it has no OIDC token. No personal access token, GitHub
   App, or GitHub secret is needed. Every checkout uses
   `persist-credentials: false`.
5. No long-lived npm write token is stored in GitHub. Publishing uses OIDC.
6. The jobs run on GitHub-hosted runners, because npm attaches provenance only
   to packages published from GitHub-hosted runners.

If publishing access breaks, compare the trusted-publisher fields with the
workflow before changing credentials.

## Choose The Version And Tag

Version `supervision` with SemVer against its published surface:

| Change                                                                                           | Example version from `0.1.7` | dist-tag |
| ------------------------------------------------------------------------------------------------ | ---------------------------- | -------- |
| Backward-compatible fix, docs, dependency maintenance, internal refactor, or public API addition | `0.1.8`                      | `latest` |
| Breaking public API or behavior change before 1.0                                                | `0.2.0`                      | `latest` |

While the package remains in the experimental `0.x` line, backward-compatible
public API additions release as patches alongside fixes. A new minor version
communicates an intentional compatibility break or reset before `1.0`. This is
the repository's release policy for the prototype phase; SemVer itself treats
`0.y.z` as initial development. Changes limited to private React Native
experiments do not by themselves change the published version.

## Release Procedure

Read npm's `latest` first, whichever way you publish:

```sh
npm view supervision dist-tags --json
```

A new stable version has to be above it, and it may be above the manifest on
`main`, because releases publish patches the manifest never names.

### Patch From A GitHub Release

1. Merge everything meant for the release to `main`.
2. On GitHub, open **Releases** and choose **Draft a new release**.
3. Under **Choose a tag**, type the new tag `vX.Y.Z`, one patch above npm's
   `latest`, and create it on publish with `main` as the target.
4. Choose **Generate release notes** and review them. Leave **Set as a
   pre-release** unticked.
5. Choose **Publish release**. The workflow checks the tag, runs
   `npm run verify` on the tagged commit, writes the version into the manifest,
   packs and smoke-tests the archive, publishes it through npm trusted
   publishing, and waits for `latest` to resolve to it.
6. Verify npm metadata, provenance, and the tarball contents:

   ```sh
   npm view supervision dist-tags --json
   npm view supervision@<version> version
   npm pack supervision@<version>
   ```

### Patch From A Prepare Pull Request And A Manual Run

1. Open a pull request that sets `packages/web/package.json` and
   `package-lock.json` to `X.Y.Z`, above npm's `latest`;
   `npm version X.Y.Z --no-git-tag-version --workspace packages/web` sets both.
   Leave the docs toolbar on the minor line, or set it to `X.Y.Z` as earlier
   releases did.
2. Run the normal validation plus the clean-consumer artifact smoke test:

   ```sh
   npm run verify
   npm run package:tarball
   npm run package:tarball:smoke
   npm run package:publish:dry-run
   ```

3. Merge it to `main`.
4. In GitHub Actions, run **Publish npm package** from `main` with `latest`.
   The workflow checks the manifest's version as it would check the tag
   `vX.Y.Z`, verifies, packs, smoke-tests, publishes the archive through npm
   trusted publishing, and waits for `latest` to resolve to it. Its
   `github-release` job then creates the annotated tag `vX.Y.Z` on the
   published commit and the GitHub Release with generated notes.
5. Verify npm as above, and confirm that the GitHub Release `vX.Y.Z` points at
   the `main` commit the run published.

### Minor Or Major

A new minor or major needs a pull request first, whichever way publishes it: a
release's tag is refused while the manifest on `main` is on another line, and a
manual run publishes the manifest as it is.

1. Open a pull request that:
   - sets `packages/web/package.json` and `package-lock.json` to `X.Y.0`;
     `npm version X.Y.0 --no-git-tag-version --workspace packages/web` sets
     both;
   - sets the docs version line in `docs/public/typedoc-icons.js` to `X.Y`;
   - adds the release's migration guide to `docs/public/guides/`, as
     `migrating-to-0.3.md` was for 0.3, with an install line that names the
     new range, such as `npm install supervision@^X.Y.0`.
2. Run the validation commands above.
3. Merge it, then either release `vX.Y.0` from `main` as in the GitHub Release
   procedure, or run **Publish npm package** from `main` with `latest`. Do one
   of the two: the other is then refused, because npm has the version.

### Prerelease

Prereleases go to `next` and leave `latest` alone. npm versions are immutable,
so each later prerelease needs a new version; `next` moves to the newest one.

From a GitHub Release:

1. Pick the branch: `main`, or a `release/*` branch when an integration needs
   to consume an unmerged commit. Its manifest has to be on the tag's minor
   line, so a prerelease of the next minor needs a `release/*` branch whose
   manifest is already at `X.Y.0`.
2. Draft a new release with the new tag `vX.Y.Z-rc.N`, that branch as the
   target, and **Set as a pre-release** ticked.
3. Choose **Publish release**. The workflow publishes to `next`.

Promoting a pre-release to a full release does not publish it to `latest`. Once
the commit is on `main`, release `vX.Y.Z` as a patch instead.

From a manual run:

1. On a `release/*` branch, set `packages/web/package.json` and
   `package-lock.json` to a unique prerelease such as `X.Y.Z-next.0`, and set
   the toolbar's `packageReleaseStatus` to `next preview`.
2. Run **Publish npm package** from that branch with `next`. A `next` run
   creates no tag and no GitHub Release.

A release branch can never publish `latest`: the workflow skips a manual
`latest` run from anywhere but `main`.

## When The Two Ways Mix

Both ways publish through the same checks and the same concurrency group, so
one publish runs at a time and a second publish of the same version stops at
the check. These are the cases to expect:

- **The manifest lags behind releases.** Releases leave the manifest alone, so
  `main` can still say 0.3.6 while releases have published 0.3.7 and 0.3.8. A
  prepare pull request that sets 0.3.7 then fails its manual run: the tag
  `v0.3.7` already exists on another commit, and npm already has the version.
  A version that no release used but that is not above npm's `latest` is
  refused as well, because `latest` never moves backwards. Set the prepare
  pull request to a version above npm's `latest` instead, 0.3.9 in this
  example, or skip the pull request and publish a GitHub Release `v0.3.9`.
- **A release publishes the version a prepare pull request set.** It works:
  the stamp writes the tag's version, which is the manifest's. A manual run of
  the same version afterwards is refused because npm has it, and there is
  nothing left to do.
- **A release is published for a version a manual run published.** A manual
  run's own release starts no workflow run. A release for the same version
  created by hand, as Recovery describes for a manual run whose dist-tag step
  went red, starts one, and that run stops at the check because npm already
  has the version. The red run is expected; the release is valid.
- **A manual run starts from another branch, or with `latest` from a
  `release/*` branch.** The `publish` job is skipped and nothing is published.

## What The Workflow Refuses

Before the dependencies install, `tools/release-tag.mjs` checks the version.
It stops the run with one error line that says what to do when:

- the tag is not `v<major>.<minor>.<patch>`, with an optional `-<prerelease>`
  part and no `+build` metadata; for a manual run the tag is `v` and the
  manifest's version;
- **Set as a pre-release**, or a manual run's dist-tag, disagrees with the
  version: a pre-release or `next` needs a `-` part, and a version with one
  needs the box ticked or `next`;
- a manual run's tag `v<version>` already exists on another commit, since the
  run could publish the version but never tag it;
- a stable version is on a commit that is not on `main`, or a prerelease on a
  commit on neither `main` nor a `release/*` branch;
- the tag's major and minor differ from `packages/web/package.json` at the
  commit;
- npm already has the version;
- a stable version is not newer than npm's `latest`, so `latest` never moves
  backwards.

To see what a release or a manual run would do before starting it, run the
same check locally. It reads git and npm and writes nothing:

```sh
git fetch origin --tags
node tools/release-tag.mjs --dry-run --tag vX.Y.Z --sha origin/main
node tools/release-tag.mjs --dry-run --tag vX.Y.Z-rc.N --prerelease --sha origin/release/X.Y
node tools/release-tag.mjs --dry-run --manual --sha origin/main
node tools/release-tag.mjs --dry-run --manual --dist-tag next --sha origin/release/X.Y
```

`--sha` defaults to the commit an existing tag points at, or to `HEAD`; with
`--manual` it defaults to `HEAD`, and the version is the manifest's there.
`--assume-unpublished <version>` treats a version as absent from npm.

## Recovery

A refused run published nothing.

For a refused release, delete it and its tag, unless npm already has that
version, and publish it again correctly:

```sh
gh release delete vX.Y.Z --cleanup-tag --yes
```

For a refused manual run, fix what the error names, usually the version in a
new prepare pull request, and run the workflow again. No tag or release exists
yet.

If a run fails for a reason that needs no code change, such as the registry or
the runner, use **Re-run failed jobs** on that run.

If publishing failed before the upload and needs a code fix, merge the fix to
`main` and publish the same version again from the new commit: npm never had
that version. For a release, delete the release and its tag first, then
release again.

Never move or reuse a tag npm already has. npm versions are immutable once
published: if a published version is broken, publish the next patch.

If the dist-tag step went red after npm accepted the upload (its last line says
the version "IS published"), the version is out. Wait until
`npm view supervision@<dist-tag> version` prints it. A re-run stops at the
check, because npm already has the version. After a manual `latest` run, the
`github-release` job did not run either: create the tag and the GitHub Release
on the published commit yourself. That release starts a workflow run that stops
at the check, as described under "When The Two Ways Mix".

```sh
gh release create vX.Y.Z --target <published commit> --title "supervision vX.Y.Z" --generate-notes
```

If npm accepted the version but only the `github-release` job failed, use
**Re-run failed jobs** on that run. The publish job is not repeated, and the
release job uses the run's original commit. Do not start a new manual run for
the same version.

## Trackers Package

`supervision-js-trackers` is `packages/trackers` published as it is: ES
modules, declarations, `README.md`, and `LICENSE`, with no runtime
dependencies. Its `exports` carry a `default` condition next to `import`, so
CommonJS code can `require()` it on Node.js 20.19+ (20.x), 22.12+ or 23+;
Node.js 22.0 to 22.11 can only `import` it. It exists for
consumers that track boxes without the browser package, such as a Node.js
backend. Core keeps bundling the same source, so a `supervision` release never
waits for a trackers release, and the reverse.

### Version And Workflow

The version is the one `packages/trackers/package.json` carries, set by a pull
request; `npm version X.Y.Z --no-git-tag-version --workspace packages/trackers`
updates the manifest and `package-lock.json` together. Follow the same SemVer
policy as `supervision`, judged against the trackers' own exports.

`.github/workflows/publish-trackers.yml` (**Publish trackers package**) runs
only by hand, from `main`. It:

1. refuses a version npm already has, a prerelease without `next`, and a
   stable version without `latest`;
2. runs `npm ci`, the package-boundary check, and the trackers typecheck and
   tests;
3. runs `npm run trackers:pack`, which builds the package and writes
   `artifacts/trackers/supervision-js-trackers-<version>.tgz`;
4. runs `npm run trackers:pack:smoke`, which checks the archive's files and
   manifest and imports and requires the four tracker factories from a clean
   consumer outside the repository;
5. publishes that archive with `--access public --tag <dist_tag>`, and waits
   until the dist-tag resolves to the version.

It uses the same `npm-publish` environment, GitHub-hosted runner, and OIDC
`id-token: write` permission as `publish-npm.yml`, with **Contents: read**
only. It creates no git tag and no GitHub Release. It runs in its own
concurrency group, so it never queues behind or cancels a `supervision`
publish.

Before merging a version change, check it locally:

```sh
npm view supervision-js-trackers dist-tags --json
npm run trackers:pack
npm run trackers:pack:smoke
npm run trackers:publish:dry-run
```

### Bootstrap: The First Version

npm trusted publishing is configured per package, and npm offers it only for a
package that already exists. The workflow therefore cannot publish the very
first version. Bootstrap once:

1. Merge the pull request that makes the package publishable, with its version
   (`0.1.0`).
2. An npm maintainer of the Roboflow organization, with two-factor
   authentication, builds and publishes that exact version from a clean
   checkout of `main`:

   ```sh
   npm ci
   npm run trackers:pack
   npm run trackers:pack:smoke
   npm publish ./artifacts/trackers/supervision-js-trackers-0.1.0.tgz --access public --tag latest
   ```

   A short-lived granular token scoped to the new package works too; revoke it
   afterwards. This version has no provenance, because it was not published from
   GitHub Actions.

3. On npmjs.com, add at least a second Roboflow maintainer to the package, and
   configure its **Trusted publisher**: GitHub Actions, organization
   `roboflow`, repository `supervision-js`, workflow `publish-trackers.yml`,
   environment `npm-publish`.
4. In the package's publishing access settings, require two-factor
   authentication and disallow tokens, so only the trusted publisher and
   maintainers with two-factor authentication can publish.

Every later version goes through a version pull request and a manual run of
**Publish trackers package**.

### Trackers Recovery

A refused run published nothing: fix the version in a new pull request and run
again. If the dist-tag step went red after the upload (its last line says the
version "IS published"), the version is out; wait for
`npm view supervision-js-trackers@<dist-tag> version` to print it, and do not
run again for that version. A broken published version is fixed by the next
patch.
