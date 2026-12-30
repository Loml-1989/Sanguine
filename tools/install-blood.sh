#!/bin/sh
# Installs the Blood compiler this project is pinned to into ~/.blood. Blood's own installer is
# taken from a fixed commit and checked here; it then checks the compiler it downloads.
set -eu
version=0.0.26
commit=5e39bf1df33b6f948a10ad29dc8060682bf0233d
sum=274a4dcb8b763c0f565110f77aa764f26b1d46dd071cbed569ecf195ede8adb3

dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
curl -fsSL "https://raw.githubusercontent.com/anomalyco/blood/$commit/tools/install/install.sh" -o "$dir/install.sh"
if command -v sha256sum >/dev/null 2>&1; then
  echo "$sum  $dir/install.sh" | sha256sum -c - >/dev/null
elif command -v shasum >/dev/null 2>&1; then
  echo "$sum  $dir/install.sh" | shasum -a 256 -c - >/dev/null
else
  echo "install-blood: neither sha256sum nor shasum found" >&2
  exit 1
fi
sh "$dir/install.sh" --version "$version" "$@"
