#!/bin/sh
# The git pre-commit hook runs this file from the repository root (design.md "Git pre-commit
# hook"). tools/install-git-hooks.mjs installs that hook from the npm prepare script, and the
# hook calls this file, so a change here needs no reinstall. set -e stops the commit at the
# first check that fails.
set -e

# Stop the commit if Git ignores any file under .kiro/ (Requirement 16.2).
sh tools/check-kiro-not-ignored.sh

# Run every property test file in tests/property/, so a new property file joins the run
# without a change here (Requirements 16.8 and 16.16).
node_modules/.bin/vitest run tests/property
