#!/usr/bin/env bash
# Show every git repo on this machine and what in it is not on GitHub.
# Changes no files, branches or remotes. It may download newer GitHub commits to compare against.
# Usage: scripts/status.sh [folder]   (default: your home folder)
#
# Not covered: agent tool folders (listed below), caches, dependencies, and repos more than 7 folders deep.
set -uo pipefail
export LC_ALL=C GIT_TERMINAL_PROMPT=0

root=${1:-$HOME}
[ -d "$root" ] || { echo "No such folder: $root" >&2; exit 1; }
root=$(cd "$root" && pwd)

# macOS has no timeout command.
command -v timeout >/dev/null || { timeout() { shift; "$@"; }; export -f timeout; }

check() {
  local dir=$1 g url refs known local_refs missing dirty branch lines="" notes="" ref n state=ok
  g() { git -C "$dir" --no-optional-locks "$@"; }
  add() { lines+="           $1"$'\n'; }
  has() { GIT_NO_LAZY_FETCH=1 git -C "$dir" cat-file -e "$1^{commit}" 2>/dev/null; }

  dirty=$(g status --porcelain -uall 2>/dev/null) || add "git status failed, so changes are unknown"
  [ -n "$dirty" ] && add "$(($(wc -l <<<"$dirty"))) uncommitted file(s)"
  n=$(($(g stash list 2>/dev/null | wc -l)))
  [ "$n" -gt 0 ] && add "$n stash(es)"

  branch=$(g branch --show-current 2>/dev/null)
  url=$(g remote get-url origin 2>/dev/null)
  if ! g rev-parse -q --verify HEAD >/dev/null 2>&1; then
    add "no commits yet"
  elif [ -z "$url" ]; then
    add "no remote, $(g rev-list --count HEAD --branches) commit(s) only on this machine"
  elif [[ $url != *github.com[:/]* ]]; then
    add "the remote is not GitHub"
  elif ! refs=$(timeout 30 git -C "$dir" ls-remote origin 2>/dev/null); then
    add "could not reach GitHub, so backup is unknown"
  else
    # Current GitHub tips of the branches this clone tracks. Fetch any that moved on, without touching refs.
    known=$(join -1 2 -2 1 -o 1.1 \
      <(awk '$2 ~ /^refs\/heads\// {sub("refs/heads/", "refs/remotes/origin/", $2); print $1, $2}' <<<"$refs" | sort -k2,2) \
      <(g for-each-ref --format='%(refname)' refs/remotes/origin | sort))
    missing=$(for n in $known; do has "$n" || echo "$n"; done)
    if [ -n "$missing" ] && [ "$(g rev-parse --is-shallow-repository)" = false ]; then
      timeout 40 git -C "$dir" fetch -q --no-tags --no-auto-gc --no-write-fetch-head --refmap= origin $missing 2>/dev/null
    fi
    known=$(for n in $known; do has "$n" && echo "$n"; done)
    # Plus every branch, tag or pull request tip on GitHub that is part of the local history.
    # refs/t3 holds undo points made by T3 Code.
    known+=$'\n'$(comm -12 <(cut -f1 <<<"$refs" | sort -u) <(g rev-list HEAD --exclude='refs/remotes/*' --exclude='refs/t3/*' --all | sort))

    # A shallow clone's boundary commits were downloaded from GitHub.
    [ "$(g rev-parse --is-shallow-repository)" = true ] && known+=$'\n'$(cat "$(g rev-parse --path-format=absolute --git-path shallow)")

    # A linked worktree shares its refs with the main checkout, so it reports only what it has checked out.
    local_refs=${branch:+refs/heads/$branch}
    local_refs=${local_refs:-HEAD}
    if [ "$(g rev-parse --path-format=absolute --git-dir)" = "$(g rev-parse --path-format=absolute --git-common-dir)" ]; then
      local_refs+=$'\n'$(g for-each-ref --format='%(refname)' | grep -vE '^refs/(remotes|t3)/|^refs/stash$')
    fi
    while read -r ref; do
      [ -n "$ref" ] || continue
      n=$({ echo "$ref"; echo --not; grep . <<<"$known"; } | g rev-list --count --stdin 2>/dev/null) || { add "$ref: could not be checked"; continue; }
      [ "$n" -gt 0 ] && add "${ref#refs/heads/}: $n commit(s) not on GitHub"
    done < <(sort -u <<<"$local_refs")
  fi

  # Ignored files never reach GitHub, and removing a worktree deletes them. Leave out what a build recreates.
  notes=$(g ls-files -oi --exclude-standard --directory 2>/dev/null |
    grep -vE '(^|/)(node_modules|\.next|\.turbo|\.astro|\.lake|\.wrangler|\.vercel|dist|build|out|coverage|__pycache__|\.venv|\.cache|test-results|playwright-report)/|\.(tsbuildinfo|pyc|olean|log)$|(^|/)(next-env\.d\.ts|\.DS_Store)$' |
    awk 'NR <= 6 {printf "%s%s", (NR > 1 ? " " : ""), $0} END {if (NR > 6) printf " and %d more", NR - 6}')
  [ -n "$lines" ] && state='AT RISK'
  printf '%-8s %s (%s)\n%s' "$state" "$dir" "${branch:-detached}" "$lines"
  [ -n "$notes" ] && printf '           ignored by git, only on this machine: %s\n' "$notes"
  return 0
}
export -f check

repos=$(find "$root" -mindepth 1 -maxdepth 7 \
  \( -name node_modules -o -name .cache -o -name uvcache -o -name .lake -o -path "$HOME/Library" \
     -o -path "$HOME/.claude" -o -path "$HOME/.codex" -o -path "$HOME/.cursor" -o -path "$HOME/.paseo" \) -prune \
  -o -name .git -print 2>/dev/null | sed 's#/\.git$##' | sort)

if [ -n "$repos" ]; then
  tr '\n' '\0' <<<"$repos" |
    xargs -0 -P 8 -I{} bash -c 'out=$(check "$1"); printf "%s\n" "$out"' _ {} |
    awk '/^(AT RISK|ok)/{k=$0} {print k "\t" NR "\t" $0}' | sort -t$'\t' -k1,1 -k2,2n | cut -f3-
else
  echo "No git repo in $root, so nothing in it was checked."
fi

# Prints "in" when a folder is a repo or inside one, "above" when repos sit below it, otherwise "none".
place() {
  local r
  while read -r r; do
    case $1/ in "$r"/*) echo in; return ;; esac
    case $r in "$1"/*) echo above; return ;; esac
  done <<<"$repos"
  echo none
}

if [ "$root" = "$HOME" ]; then
  shopt -s nullglob
  loose=$(for d in "$HOME"/*/; do
    d=${d%/}
    [ "$d" = "$HOME/Library" ] && continue
    case $(place "$d") in
      none) du -sh "$d" ;;
      above) for c in "$d"/*/ "$d"/.[!.]*/; do [ "$(place "${c%/}")" = none ] && du -sh "${c%/}"; done ;;
    esac
  done 2>/dev/null | sort -rh | awk '$1 != "4.0K" && $1 != "0B" && $1 != "0"')
  [ -n "$loose" ] && printf '\nNot in git, so not backed up by GitHub:\n%s\n' "$loose"
  printf '\n%s\n' "$(df -h / | awk 'NR==2{print "disk: " $3 " used, " $4 " free"}')"
fi
exit 0
