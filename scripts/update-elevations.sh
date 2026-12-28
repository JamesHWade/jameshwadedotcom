#!/usr/bin/env bash
# Refresh the trailing 12-month commit counts that set peak heights on the homepage map.
# Usage: scripts/update-elevations.sh   (needs the GitHub CLI, signed in)
set -euo pipefail
cd "$(dirname "$0")/.."

file=data/atlas.yml
since=$(date -u -v-1y +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d '1 year ago' +%Y-%m-%dT%H:%M:%SZ)
line=""
number=0

# Each place lists `commits:` before `repo:`, so remember where the count was
# and rewrite that line once the repository name turns up.
while IFS= read -r text; do
  number=$((number + 1))
  case "$text" in
    "- id:"*) line="" ;;
    "  commits:"*) line=$number; old=${text##*: } ;;
    "  repo: https://github.com/"*)
      [ -n "$line" ] || continue
      repo=${text#*github.com/}
      new=$(gh api graphql -F owner="${repo%%/*}" -F name="${repo##*/}" -F since="$since" \
        --jq .data.repository.defaultBranchRef.target.history.totalCount \
        -f query='query($owner: String!, $name: String!, $since: GitTimestamp!) {
          repository(owner: $owner, name: $name) {
            defaultBranchRef { target { ... on Commit { history(since: $since) { totalCount } } } }
          }
        }')
      [[ "$new" =~ ^[0-9]+$ ]] || { echo "No commit count for $repo" >&2; exit 1; }
      perl -pi -e "s/\\d+/$new/ if \$. == $line" "$file"
      printf '%-32s %s -> %s (since %s)\n' "$repo" "$old" "$new" "${since%%T*}"
      line=""
      ;;
  esac
done < <(cat "$file")
