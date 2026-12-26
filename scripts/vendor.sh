#!/bin/sh
# Rebuilds public/engine/vendor from the pinned packages in package.json.
set -eu
cp node_modules/axe-core/axe.min.js public/engine/vendor/axe.min.js
npx esbuild node_modules/parse5/dist/index.js --bundle --format=esm --minify --legal-comments=eof --outfile=public/engine/vendor/parse5.js
