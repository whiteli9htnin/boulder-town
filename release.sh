#!/usr/bin/env bash
# Publish a new version: ./release.sh 2.1 "What changed"
#  1. sets the version in src/game.js and the Android app   2. builds index.html (one offline file with three.js inside)
#  3. builds and signs BoulderTown.apk   4. commits, tags and pushes (GitHub Pages serves the new game)
#  5. makes a GitHub release with boulder-town.html and BoulderTown.apk attached
# Open games and the phone app see the update within 4 hours (or right away with Settings > Check now).
set -e
cd "$(dirname "$0")"
VER="$1"; NOTES="${2:-Update}"
[ -n "$VER" ] || { echo "usage: ./release.sh <version> \"notes\""; exit 1; }
sed -i "s/const VERSION = '[^']*';/const VERSION = '$VER';/" src/game.js
CODE=$(( $(grep -o 'versionCode="[0-9]*"' android/AndroidManifest.xml | grep -o '[0-9]*') + 1 ))
sed -i "s/versionCode=\"[0-9]*\"/versionCode=\"$CODE\"/; s/versionName=\"[^\"]*\"/versionName=\"$VER\"/" android/AndroidManifest.xml
# stop if the game code has a syntax error, so a broken build is never published
node -e "new Function(require('fs').readFileSync('src/game.js','utf8'))" || { echo "game.js has a syntax error"; exit 1; }
node build.js
bash android/build.sh | tail -1
mkdir -p dist && cp index.html dist/boulder-town.html && cp BoulderTown.apk dist/BoulderTown.apk
git add -A; git commit -qm "v$VER: $NOTES" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" || true
git tag "v$VER"; git push -q origin HEAD --tags
gh release create "v$VER" dist/boulder-town.html dist/BoulderTown.apk --title "v$VER - $NOTES" --notes "$NOTES"
