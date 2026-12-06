#!/bin/bash
# Builds "stole.cc Helper.app" (Apple silicon and Intel) into helper/build, and a zip of it.
# Needs Xcode or its command line tools: xcode-select --install
set -euo pipefail
cd "$(dirname "$0")"
APP="build/stole.cc Helper.app"
rm -rf build
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

for arch in arm64 x86_64; do
    swiftc -O -swift-version 5 -target "$arch-apple-macos13.0" main.swift -o "build/stole-helper-$arch"
done
lipo -create build/stole-helper-arm64 build/stole-helper-x86_64 -output "$APP/Contents/MacOS/stole-helper"
rm build/stole-helper-arm64 build/stole-helper-x86_64
cp Info.plist "$APP/Contents/Info.plist"
cp remote.html "$APP/Contents/Resources/remote.html"   # the phone remote it serves

# the icon, from the site's own
if [ -f ../apple-touch-icon.png ]; then
    ICONSET=build/AppIcon.iconset
    mkdir -p "$ICONSET"
    for s in 16 32 128 256 512; do
        sips -z $s $s ../apple-touch-icon.png --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
        sips -z $((s * 2)) $((s * 2)) ../apple-touch-icon.png --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
    done
    iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"
    rm -rf "$ICONSET"
fi

# signed for this Mac only (no developer ID): macOS asks once whether to open it
codesign --force --sign - "$APP"
(cd build && ditto -c -k --keepParent "stole.cc Helper.app" stole-helper.zip)
echo "built: helper/$APP"
