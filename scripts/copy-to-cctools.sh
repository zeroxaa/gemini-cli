#!/bin/bash
# Copy bundled gemini.js to cctools and microsandbox locations

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
BUNDLE_FILE="$PROJECT_ROOT/bundle/gemini.js"

# Check if bundle exists
if [ ! -f "$BUNDLE_FILE" ]; then
  echo "Error: Bundle file not found at $BUNDLE_FILE"
  echo "Please run 'npm run bundle' first"
  exit 1
fi

# Copy to cctools
CCTOOLS_TARGET="/Users/homo/src/cc/cctools/gemini.js"
if [ -d "$(dirname "$CCTOOLS_TARGET")" ]; then
  echo "Copying to cctools: $CCTOOLS_TARGET"
  cp "$BUNDLE_FILE" "$CCTOOLS_TARGET"
  echo "✓ Copied to cctools"
else
  echo "Warning: cctools directory not found, skipping: $(dirname "$CCTOOLS_TARGET")"
fi

# Copy to microsandbox CCVM image
MICROSANDBOX_TARGET="/Users/homo/src/cc/microsandbox/sdk-images/ccvm/gemini-patched.js"
if [ -d "$(dirname "$MICROSANDBOX_TARGET")" ]; then
  echo "Copying to microsandbox CCVM: $MICROSANDBOX_TARGET"
  cp "$BUNDLE_FILE" "$MICROSANDBOX_TARGET"
  echo "✓ Copied to microsandbox"
else
  echo "Warning: microsandbox directory not found, skipping: $(dirname "$MICROSANDBOX_TARGET")"
fi

echo ""
echo "✓ Successfully copied gemini.js bundle to all locations"
