# npm Release Operations

This repository publishes one public package: `supervision`. The root workspace,
`supervision-js-trackers`, `supervision-js-core`,
`supervision-js-web-video-engine`, and `supervision-js-react-native` remain
private. The tracker workspace is compiled into core, and the web video engine
is staged into the browser package's `dist`, rather than shipped as further
installable packages.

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

Publishing a GitHub Release runs `.github/workflows/publish-npm.yml`, which
recreates and independently validates that artifact before publishing it. The
release tag is the version: the release `v<version>` publishes `<version>`. A
release marked as a pre-release publishes to the `next` dist-tag. Any other
release publishes to `latest`, the version `npm install supervision` resolves.
Promoting a pre-release to a full release later does not publish again.
GitHub runs the workflow as it is at the tagged commit, so a tag on a commit
from before this workflow existed publishes nothing.

The GitHub Release is the canonical GitHub record of a version, and npm is the
canonical installation source. The private workspaces have no version of their
own that anyone can install.

## The Version Comes From The Tag

The published patch comes from the release tag, not from the manifest.
`packages/web/package.json` on `main` carries the minor line: the next release
has its major and minor, and its patch only records the last version someone
set by hand. The workflow writes the tag's version into
`packages/web/package.json` and `package-lock.json` on the runner, after
`npm run verify` has passed on the tagged commit as it is, and packs that.
Nothing commits the stamped version back. A patch release therefore needs no
pull request, and the manifest on `main` usually names an older patch than
npm's `latest`.

The docs keep only the minor line as well. The toolbar line in
`docs/public/typedoc-icons.js` names the minor, such as `0.3`, and
`npm run docs:check` ties it to the manifest's major and minor. Install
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
   deployment policy, so publishing a release publishes to npm right away.
   Anyone who can publish a release in this repository can publish to npm. To
   require an approval, add required reviewers to the environment; to limit
   who can create release tags, add a tag ruleset for `v*`. A deployment
   policy added to the environment has to allow tags matching `v*`, because the
   job runs on the release tag, not on a branch.
4. The `publish` job has **Contents: read** and **id-token: write**. It writes
   nothing to GitHub, because the release and its tag exist before it starts.
   No personal access token, GitHub App, or GitHub secret is needed. Checkout
   uses `persist-credentials: false`.
5. No long-lived npm write token is stored in GitHub. Publishing uses OIDC.
6. The job runs on a GitHub-hosted runner, because npm attaches provenance only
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

### Patch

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

### Minor Or Major

A new minor or major needs a pull request first, because its tag is refused
while the manifest on `main` is on another line.

1. Open a pull request that:
   - sets `packages/web/package.json` and `package-lock.json` to `X.Y.0`;
     `npm version X.Y.0 --no-git-tag-version --workspace packages/web` sets
     both;
   - sets the docs version line in `docs/public/typedoc-icons.js` to `X.Y`;
   - adds the release's migration guide to `docs/public/guides/`, as
     `migrating-to-0.3.md` was for 0.3, with an install line that names the
     new range, such as `npm install supervision@^X.Y.0`.
2. Run the normal validation plus the clean-consumer artifact smoke test:

   ```sh
   npm run verify
   npm run package:tarball
   npm run package:tarball:smoke
   npm run package:publish:dry-run
   ```

3. Merge it, then release `vX.Y.0` from `main` as in the patch procedure.

### Prerelease

1. Pick the branch: `main`, or a `release/*` branch when an integration needs
   to consume an unmerged commit. Its manifest has to be on the tag's minor
   line, so a prerelease of the next minor needs a `release/*` branch whose
   manifest is already at `X.Y.0`.
2. Draft a new release with the new tag `vX.Y.Z-rc.N`, that branch as the
   target, and **Set as a pre-release** ticked.
3. Choose **Publish release**. The workflow publishes to `next` and leaves
   `latest` alone. npm versions are immutable, so each later prerelease needs a
   new tag, such as `vX.Y.Z-rc.2` after `vX.Y.Z-rc.1`; `next` moves to the
   newest one.

Promoting a pre-release to a full release does not publish it to `latest`. Once
the commit is on `main`, release `vX.Y.Z` as a patch instead.

## What The Workflow Refuses

Before the dependencies install, `tools/release-tag.mjs` checks the release.
It stops the run with one error line that says what to do when:

- the tag is not `v<major>.<minor>.<patch>`, with an optional `-<prerelease>`
  part and no `+build` metadata;
- **Set as a pre-release** disagrees with the tag: a pre-release needs a `-`
  part, and a tag with one needs the box ticked;
- a stable tag is on a commit that is not on `main`, or a prerelease tag is on
  a commit on neither `main` nor a `release/*` branch;
- the tag's major and minor differ from `packages/web/package.json` at the
  tagged commit;
- npm already has the version;
- a stable version is not newer than npm's `latest`, so `latest` never moves
  backwards.

To see what a tag would do before publishing it, run the same check locally.
It reads git and npm and writes nothing:

```sh
git fetch origin --tags
node tools/release-tag.mjs --dry-run --tag vX.Y.Z --sha origin/main
node tools/release-tag.mjs --dry-run --tag vX.Y.Z-rc.N --prerelease --sha origin/release/X.Y
```

`--sha` defaults to the commit an existing tag points at, or to `HEAD`.
`--assume-unpublished <version>` treats a version as absent from npm.

## Recovery

A refused release published nothing. Delete it and its tag, unless npm already
has that version, and publish it again correctly:

```sh
gh release delete vX.Y.Z --cleanup-tag --yes
```

If a run fails for a reason that needs no code change, such as the registry or
the runner, use **Re-run failed jobs** on that run.

If publishing failed before the upload and needs a code fix, delete the release
and its tag, merge the fix to `main`, and release the same version again from
the new commit. npm never had that version, so the tag name is free.

Never move or reuse a tag npm already has. npm versions are immutable once
published: if a published version is broken, release the next patch.

If the dist-tag step went red after npm accepted the upload (its last line says
the version "IS published"), the version is out. Wait until
`npm view supervision@<dist-tag> version` prints it; nothing else is needed. A
re-run stops at the tag check, because npm already has the version.
