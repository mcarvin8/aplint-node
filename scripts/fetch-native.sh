#!/usr/bin/env bash
# Download the Linux x64 reference binary into a temporary directory.
set -euo pipefail
tag=$1
work=$2
asset="aplint-$tag-x86_64-unknown-linux-gnu"
release="https://github.com/mcarvin8/aplint/releases/download/$tag"
fetch() { curl --fail --silent --show-error --location --retry 3 "$1" -o "$2"; }
(
  cd "$work"
  fetch "$release/$asset.tar.gz" "$asset.tar.gz"
  fetch "$release/$asset.sha256" "$asset.sha256"
  sha256sum --check "$asset.sha256"
  tar -xzf "$asset.tar.gz"
)
