#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
output_dir="$root/build"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
name="GenUI Canvas"
version="$(node -p 'require(process.argv[1]).version' "$root/desktop/package.json")"
image="$output_dir/GenUI-Canvas-$version-macOS-arm64.dmg"

mkdir -p "$stage/source/web" "$stage/image" "$output_dir"
cp "$root/desktop/"{package.json,main.cjs} "$stage/source/"
cp "$root/web/"{index.html,style.css,app.js,connection.js,live.js,multimodal.js} "$stage/source/web/"
npx --yes --package @electron/packager@20.3.1 electron-packager "$stage/source" "$name" \
  --platform darwin --arch arm64 --electron-version 45.7.0 --app-bundle-id org.genui.canvas \
  --extend-info "$root/desktop/Info.plist" --out "$stage/build"
bundle="$stage/build/$name-darwin-arm64/$name.app"
codesign --force --deep --sign - "$bundle"
codesign --verify --deep --strict "$bundle"
ditto "$bundle" "$stage/image/$name.app"
ln -s /Applications "$stage/image/Applications"
hdiutil create -volname "$name" -srcfolder "$stage/image" -format UDZO -ov "$image"
hdiutil verify "$image"
