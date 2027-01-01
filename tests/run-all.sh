#!/usr/bin/env bash
# Run every node test in tests/*.mjs except the Chrome ones (browser.mjs, audio-browser*.mjs, budget.mjs) and helper
# modules (webaudio-mock.mjs). Prints "name exit fails" per file; exits non-zero if any file fails.
#   bash tests/run-all.sh            (logs kept in a temp dir, printed at the end)
cd "$(dirname "$0")/.." || exit 2
LOGS=$(mktemp -d "${TMPDIR:-/tmp}/apex-tests.XXXXXX")
bad=0
printf '%-20s %4s %5s\n' name exit fails
for f in tests/*.mjs; do
  n=$(basename "$f" .mjs)
  case "$n" in browser|audio-browser*|budget|damage-measure|webaudio-mock) continue ;; esac
  node "$f" > "$LOGS/$n.log" 2>&1
  code=$?
  fails=$(grep -c '^FAIL' "$LOGS/$n.log")
  printf '%-20s %4s %5s\n' "$n" "$code" "$fails"
  if [ "$code" -ne 0 ] || [ "$fails" -ne 0 ]; then bad=$((bad + 1)); grep '^FAIL' "$LOGS/$n.log" | head -5 | sed 's/^/    /'; fi
done
echo "logs: $LOGS"
if [ "$bad" -ne 0 ]; then echo "$bad test file(s) failed"; exit 1; fi
echo "all passed"
