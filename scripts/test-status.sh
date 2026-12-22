#!/usr/bin/env bash
# Runs status.sh against throwaway repos in known states. Needs only git and bash.
set -uo pipefail
status=$(cd "$(dirname "$0")" && pwd)/status.sh
tmp=$(cd "$(mktemp -d)" && pwd -P); trap 'rm -rf "$tmp"' EXIT
cd "$tmp" || exit 1
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
remote=$tmp/github.com/origin.git
failed=0

commit() { git -C "$1" commit -q --allow-empty -m "$2"; }
loose() { git -C a commit-tree -m loose 'HEAD^{tree}' -p HEAD; }
# expect <name> <first word> <text the output must contain> <folder>
expect() {
  local out; out=$("$status" "$tmp/${4:-a}" 2>&1)
  if [[ $out == "$2"* && $out == *"$3"* ]]; then echo "pass  $1"
  else echo "FAIL  $1"; printf '%s\n' "$out" | sed 's/^/        /'; failed=1; fi
}

git init -q --bare -b main "$remote"; git init -q -b main a; git -C a remote add origin "$remote"
expect "no commits" "AT RISK" "no commits yet"
commit a one; git -C a push -q origin main; expect "everything pushed" "ok" ""
commit a two; expect "unpushed commit" "AT RISK" "main: 1 commit(s)"; git -C a push -q origin main
touch a/new; expect "uncommitted file" "AT RISK" "1 uncommitted"
git -C a stash -q -u; expect "stash" "AT RISK" "1 stash"; git -C a stash drop -q
git clone -q "$remote" b; commit b three; git -C b push -q origin main; expect "GitHub moved ahead" "ok" ""
git clone -q --depth 1 "file://$remote" s; git -C s remote set-url origin "$remote"; commit b later; git -C b push -q origin main
expect "shallow clone, GitHub moved ahead" "ok" "" s; commit s mine; expect "shallow clone, unpushed commit" "AT RISK" "main: 1 commit(s)" s
git -C a checkout -q -b f; commit a four; git -C a push -q origin f; git -C b push -q -f origin main:f
expect "force-pushed away" "AT RISK" "f: 1 commit(s)"; git -C a push -q -f origin f
git -C a update-ref refs/recovery/x "$(loose)"; expect "hidden ref" "AT RISK" "refs/recovery/x: 1"; git -C a update-ref -d refs/recovery/x
git -C a tag t "$(loose)"; expect "local tag" "AT RISK" "refs/tags/t: 1"; git -C a tag -d t >/dev/null
echo private.txt >> a/.git/info/exclude; touch a/private.txt; expect "ignored file is named" "ok" "only on this machine: private.txt"
echo out/ >> a/.git/info/exclude; mkdir a/out; touch a/out/thesis; expect "ignored build folder is named" "ok" "out/"
git -C a tag -a -m note v1; expect "unpushed annotated tag" "AT RISK" "refs/tags/v1: tag not on GitHub"; git -C a tag -d v1 >/dev/null
echo 1 > a/tracked; git -C a add tracked; git -C a commit -q -m tracked; git -C a push -q origin f
git -C a update-index --skip-worktree tracked; expect "edits hidden from status" "AT RISK" "1 file(s) hidden"; git -C a update-index --no-skip-worktree tracked
git -C a worktree add -q "$tmp/w" -b wt; commit w five; expect "linked worktree" "AT RISK" "wt: 1 commit(s)" w
[ "$("$status" w | grep -cE '^(ok|AT RISK)')" = 1 ] && echo "pass  a worktree reports only itself" || { echo "FAIL  a worktree reports only itself"; failed=1; }
git -C a worktree add -q "$tmp/.claude/w2" -b w2; touch .claude/w2/new; out=$(HOME=$tmp expect "worktree in a skipped folder" "AT RISK" ".claude/w2 (w2)" a); echo "$out"; [[ $out == pass* ]] || failed=1
git -C a worktree remove --force "$tmp/w"; git -C a worktree remove --force "$tmp/.claude/w2"; git -C a branch -q -D wt w2
git clone -q --bare "$remote" bare.git; git -C bare.git worktree add -q "$tmp/bw" main 2>/dev/null; git -C bare.git branch hidden "$(git -C bw commit-tree -m loose 'HEAD^{tree}' -p HEAD)"
expect "worktree of a bare clone" "AT RISK" "hidden: 1 commit(s)" bw
git -C a remote rename origin up; expect "remote not named origin" "ok" ""; git -C a remote rename up origin
ln -s a link; expect "path through a symlink" "ok" "" link
mkdir -p home/docs; dd if=/dev/zero of=home/docs/f bs=1024 count=64 2>/dev/null; git clone -q "$remote" home/r
out=$(HOME=$tmp/home "$status" 2>&1); code=$?
if [ $code = 0 ] && [[ $out == *"home/docs"* && $out == *"disk: "* && $out != *rror* ]]; then echo "pass  whole home folder"; else echo "FAIL  whole home folder ($code)"; echo "$out"; failed=1; fi
git -C a remote set-url origin "$tmp/github.com/gone.git"; expect "unreachable" "AT RISK" "backup is unknown"
git -C a remote set-url origin "$tmp/elsewhere.git"; expect "not GitHub" "AT RISK" "not GitHub"
git -C a remote remove origin; expect "no remote" "AT RISK" "no remote"
mkdir plain; expect "no repo" "No git repo" "" plain
"$status" "$tmp/typo" >/dev/null 2>&1 && { echo "FAIL  wrong path"; failed=1; } || echo "pass  wrong path"
exit $failed
