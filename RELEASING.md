# Releasing @mcarvin/aplint

Release Please manages the npm version, changelog and GitHub tags. The manifest starts at
`0.0.1`. The initial feature commit targets `0.1.0`. The private Rust addon is never
published to crates.io. Its package version is independent of the npm release. To upgrade the
engine, change the exact aplint dependency, the version returned in `src/lib.rs` and the
test expectations, then regenerate Cargo.lock and run the test suite.

## Build and review

The manual **Native packages** workflow (`release.yml`) builds x64 and ARM64 for macOS,
Windows MSVC, Linux glibc and Linux musl. It creates eight platform packages, pins them as
optional dependencies of the main package and tests a clean Linux installation from the
tarballs. It also checks the Linux addon against the corresponding native Rust release on the full corpus before publishing. Run it in `build` mode to inspect the packages artifact without publishing.
The other modes require a version tag matching package.json. Use the release tag in the
workflow's ref selector, or pass `--ref v0.1.0` to `gh workflow run`.

## First npm release

1. Merge the Release Please PR and wait for the tag. Confirm that your npm account can publish under `@mcarvin`.
2. Create a short-lived [granular npm token](https://docs.npmjs.com/creating-and-viewing-access-tokens/) for the scope with **Read and write (stage only)** permissions. Store it as the Actions secret `NPM_STAGE_TOKEN` on this repository.
3. Run **Native packages** on the release tag with `stage`. This [stages](https://docs.npmjs.com/staged-publishing/) all nine packages for approval. npm creates public placeholder versions for new names.
4. Review and approve the eight native packages first. Approve `@mcarvin/aplint` last so installations can resolve their native dependency. Revoke the token and remove the GitHub secret.
5. Run **Published smoke test** to check the public installation on all three OS families.

## Later releases

Configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) separately for
the root and each platform package. Use GitHub Actions, owner `mcarvin8`, repository
`aplint-node`, workflow filename `release.yml` and direct publish permission.
Configure the publishers close to the next release so they can be validated before expiry.
Run **Native packages** on the new tag with `oidc`. This publishes the platform packages
first, followed by the main package. No npm token is used in this mode.
