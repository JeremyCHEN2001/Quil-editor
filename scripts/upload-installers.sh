#!/usr/bin/env bash
set -euo pipefail

draft=$(gh release view "$RELEASE_TAG" --json isDraft --jq '.isDraft')
if [[ "$draft" != true ]]; then
  echo "A draft release is required for uploading installers" >&2
  exit 1
fi
version="${RELEASE_TAG#v}"
case "$RUNNER_OS" in
  macOS) files=("release/Quil-$version-mac-arm64.dmg" "release/Quil-$version-mac-arm64.zip"
                "release/Quil-$version-mac-x64.dmg" "release/Quil-$version-mac-x64.zip");;
  Windows) files=("release/Quil-$version-win-x64.exe");;
  Linux) files=("release/Quil-$version-linux-x64.AppImage");;
  *) echo "Unknown runner OS: $RUNNER_OS" >&2; exit 1;;
esac
for file in "${files[@]}"; do
  if [[ ! -f "$file" || ! -s "$file" ]]; then
    echo "Expected a non-empty installer: $file" >&2
    exit 1
  fi
done
gh release upload "$RELEASE_TAG" "${files[@]}" --clobber
