#!/usr/bin/env bash
# Publish a new version: ./release.sh 1.1 "What changed"
#  1. sets the version in index.html   2. commits, tags and pushes (GitHub Pages serves the new game)
#  3. makes a GitHub release with boulder-town.html attached
# Open games see the update within 4 hours (or right away with Settings > Check now).
set -e
cd "$(dirname "$0")"
VER="$1"; NOTES="${2:-Update}"
[ -n "$VER" ] || { echo "usage: ./release.sh <version> \"notes\""; exit 1; }
sed -i "s/const VERSION = '[^']*';/const VERSION = '$VER';/" index.html
mkdir -p dist && cp index.html dist/boulder-town.html
git add -A; git commit -qm "v$VER: $NOTES" || true
git tag "v$VER"; git push -q origin HEAD --tags
gh release create "v$VER" dist/boulder-town.html --title "v$VER - $NOTES" --notes "$NOTES"
