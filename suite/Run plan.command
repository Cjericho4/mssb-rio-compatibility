#!/bin/zsh
set -eu
umask 077
root=${0:A:h}
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null; then
  echo "Node.js 22 or later is required."
  exit 2
fi
plan=${1:-}
if [[ -z "$plan" ]]; then
  plan=$(osascript -e 'POSIX path of (choose file with prompt "Select a JSON plan from Mod test builder")')
fi
if [[ ! -f "$root/runner/practice.txt" ]]; then
  echo "Missing practice setup. See runner/README.md."
  exit 2
fi
node "$root/runner/play.cjs" --check --plan "$plan" >/dev/null
rio=${RIO_APP:-"$HOME/Desktop/ProjectRio.app"}
disc=${RIO_DISC:-"$HOME/Desktop/Mario Superstar Baseball (US).iso"}
if [[ ! -e "$rio" ]]; then
  rio=$(osascript -e 'POSIX path of (choose file of type {"com.apple.application-bundle"} with prompt "Select Project Rio 2.3.2")')
fi
if [[ ! -f "$disc" ]]; then
  disc=$(osascript -e 'POSIX path of (choose file with prompt "Select the US game ISO")')
fi
runs=${RIO_RUNS:-"$root/Runs"}
mkdir -p "$runs"
out="$runs/$(date '+%Y-%m-%d %H-%M-%S')-$$"
runner_args=()
if [[ ${2:-} == "--report" ]]; then
  runner_args+=(--report)
fi
rc=0
node "$root/runner/play.cjs" --plan "$plan" --rio "${rio%/}" --disc "$disc" --out "$out" "${runner_args[@]}" || rc=$?
if [[ -f "$out/review.json" ]]; then
  echo "Run summary saved to $out/review.json"
fi
exit $rc
