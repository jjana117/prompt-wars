#!/bin/sh
# Double-click (macOS) or run (Linux) to host Prompt Wars: starts the server, the tunnel for phones, and the host screen.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo
  echo "  Prompt Wars needs Node.js 22.18 or newer: https://nodejs.org/"
  echo "  Install it, then start this file again."
  (open https://nodejs.org/ || xdg-open https://nodejs.org/) >/dev/null 2>&1
  printf "  Press Enter to close. "; read -r _
  exit 1
fi
node scripts/host.mjs
