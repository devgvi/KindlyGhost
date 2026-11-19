#!/bin/sh
# The git pre-commit hook runs this check (design.md "Git pre-commit hook"). It stops the
# commit when Git ignores any file under .kiro/, because the specs, steering, and hooks there
# must stay committed (Requirement 16.2). It checks every file under .kiro/ that Git tracks or
# that is in the working tree. --no-index checks tracked files against the ignore rules too,
# which git check-ignore skips by default.

top=$(git rev-parse --show-toplevel) || exit 1
cd "$top" || exit 1
files=$(git ls-files --cached --others -- .kiro) || exit 1

# git check-ignore exits with 0 when it ignores at least one file, and with 1 when it ignores none.
status=0
ignored=$(printf '%s' "$files" | git check-ignore --no-index --stdin) || status=$?
if [ "$status" -eq 1 ]; then
  exit 0
fi
if [ "$status" -ne 0 ]; then
  echo "pre-commit: the .kiro/ check could not run, because git check-ignore failed with exit code $status." >&2
  exit 1
fi

echo 'pre-commit: Git ignores these files under .kiro/, so they would not be committed (Requirement 16.2).' >&2
echo 'pre-commit: each line shows the ignore rule as source:line:pattern, then the file.' >&2
printf '%s\n' "$ignored" | git check-ignore --no-index --verbose --stdin >&2
echo 'pre-commit: change or remove each rule, or delete a file that does not belong in .kiro/, then commit again.' >&2
exit 1
