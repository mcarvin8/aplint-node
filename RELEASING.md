# Releasing @mcarvin/aplint

Merge the Release Please PR after reviewing the version and changelog. Release Please
uses RELEASE_PLEASE_TOKEN to publish a GitHub release. Keep this token configured so
the release event can trigger the Native packages workflow in release.yml.

Publishing a stable GitHub release with a v-prefixed tag triggers npm publishing,
including when someone publishes the release manually. The tag must match the
package.json version. Prereleases and manual workflow runs only build and test.
Use Run workflow on the desired ref to inspect the packages artifact.

The workflow builds x64 and ARM64 binaries for macOS, Windows MSVC, Linux glibc and
Linux musl. It tests an offline Linux installation before publishing all eight
platform packages and then @mcarvin/aplint with provenance. Corpus comparisons
run independently. Run Published smoke test after publishing to check npm installs.

Configure npm trusted publishing for all nine packages with owner mcarvin8,
repository aplint-node, workflow release.yml and direct publishing permission.
No npm token is required.

The private Rust addon is never published to crates.io. To upgrade the engine,
change the exact aplint dependency, the version returned in src/lib.rs and the test
expectations, then regenerate Cargo.lock and run the test suite.
