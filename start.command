#!/bin/zsh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js is not installed or not in PATH."
  read -r -k 1 "?Press any key to close..."
  exit 1
fi
exec node server/index.js --open
