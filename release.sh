#!/usr/bin/env bash
# Publish a new version: ./release.sh 2.1 "What changed"
#  1. sets the version in src/game.js   2. builds index.html (one offline file with three.js inside)
#  3. commits, tags and pushes (GitHub Pages serves the new game)   4. makes a GitHub release with boulder-town.html attached
# Open games see the update within 4 hours (or right away with Settings > Check now).
set -e
cd "$(dirname "$0")"
VER="$1"; NOTES="${2:-Update}"
[ -n "$VER" ] || { echo "usage: ./release.sh <version> \"notes\""; exit 1; }
sed -i "s/const VERSION = '[^']*';/const VERSION = '$VER';/" src/game.js
node build.js
mkdir -p dist && cp index.html dist/boulder-town.html
git add -A; git commit -qm "v$VER: $NOTES" || true
git tag "v$VER"; git push -q origin HEAD --tags
gh release create "v$VER" dist/boulder-town.html --title "v$VER - $NOTES" --notes "$NOTES"
