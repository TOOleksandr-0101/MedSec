#!/bin/sh
set -eu
cd "$(dirname "$0")"
test "$(uname -sm)" = "Darwin arm64"
mkdir -p .build
cd .build
archive=libzcashlc.xcframework.zip
if [ ! -f "$archive" ]; then
  curl -fsSL "https://github.com/zodl-inc/zodl-swift-wallet-sdk/releases/download/8.2.1/$archive" -o "$archive.tmp"
  mv "$archive.tmp" "$archive"
fi
echo "e1cb9407d2b7daaa805eec17900e78dae8e2954d4ad8441b44e7175417a360ca  $archive" | shasum -a 256 -c -
unzip -oq "$archive" '*macos-arm64/*'
clang ../client.c -Flibzcashlc.xcframework/macos-arm64 -framework libzcashlc \
  -framework Security -framework SystemConfiguration -framework CoreFoundation -lsqlite3 -o client
