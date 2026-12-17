#!/usr/bin/env bash
# Run from a release build of aplint-node on Linux x64.
set -euo pipefail
cd "$(dirname "$0")/.."
tag="v$(node -p "require('./index.js').version()")"
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Invalid aplint version: $tag" >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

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
export APLINT="$work/aplint"

# Read both lists from the engine tag, independently of the Rust main branch.
projects=()
for list in corpus.txt flow-corpus.txt; do
  fetch "https://raw.githubusercontent.com/mcarvin8/aplint/$tag/scripts/$list" "$work/$list"
  while read -r name repo || [[ -n "$name" ]]; do
    [[ -z "$name" || "$name" == \#* ]] && continue
    [[ "$name" =~ ^[a-zA-Z0-9_-]+$ && "$repo" =~ ^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$ ]] || exit 1
    dir="$work/corpus/$name"
    if [[ ! -d "$dir" ]]; then
      git clone --quiet --depth 1 "https://github.com/$repo.git" "$dir"
      projects+=("$dir")
    fi
  done < "$work/$list"
done
node scripts/compare.mjs "${projects[@]}"
