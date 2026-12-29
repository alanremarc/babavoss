#!/usr/bin/env bash
# Stage the same standalone player and installation skill locally and for GitHub Releases.
set -euo pipefail
cd "$(dirname "$0")/.."
version=${VERSION:-dev}
[[ "$version" == dev || "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 2
if [[ "$version" == dev ]]; then
  version=$(bun -p 'require("./package.json").version')+dev
fi
out=dist/voss-release
mkdir -p "$out"
bun scripts/build-player.ts
for target in linux/amd64 linux/arm64 darwin/amd64 darwin/arm64; do
  os=${target%/*}
  arch=${target#*/}
  CGO_ENABLED=0 GOOS="$os" GOARCH="$arch" go build -trimpath -ldflags="-s -w -X main.version=$version" \
    -o "$out/voss-$os-$arch" ./host/cmd/voss
done
(cd skills && tar -czf "../$out/voss-install.tar.gz" voss-install/SKILL.md voss-install/references/*.md voss-install/scripts/*.sh)
cd "$out"
assets=(voss-linux-amd64 voss-linux-arm64 voss-darwin-amd64 voss-darwin-arm64 voss-install.tar.gz)
if command -v sha256sum >/dev/null; then
  sha256sum "${assets[@]}" > checksums.txt
else
  shasum -a 256 "${assets[@]}" > checksums.txt
fi
