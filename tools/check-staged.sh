#!/bin/sh
# Refuses a commit that stages anything from the bought packs:
#  - anything under dist/ and any .pak (the packed art and sound);
#  - any file whose bytes match a file in the packs ($HUMBLE, default /srv/games/assets/humble),
#    checked for images and sounds;
#  - any path naming a pack folder.
# Install once per clone:  git config core.hooksPath tools/hooks
# Run by hand:             sh tools/check-staged.sh [--all]   (--all checks every tracked file)
HUMBLE=${HUMBLE:-/srv/games/assets/humble}
if [ "$1" = "--all" ]; then files=$(git ls-files); else files=$(git diff --cached --name-only --diff-filter=ACMR); fi
[ -z "$files" ] && exit 0
bad=0
packs='GuttyKreum|JapanCollection|Portraitsv1|transparent_bg|Individual_Icons'
for f in $files; do
  case "$f" in
    dist/*|*.pak|.cache/*) echo "check-staged: $f is packed bought art/sound (dist/, .pak): not allowed in git." >&2; bad=1; continue ;;
  esac
  if echo "$f" | grep -Eiq "$packs"; then echo "check-staged: $f looks like a file from a bought pack." >&2; bad=1; continue; fi
  case "$f" in
    *.png|*.PNG|*.wav|*.ogg|*.mp3|*.gif|*.aseprite)
      if [ -d "$HUMBLE" ] && [ -f "$f" ]; then
        size=$(wc -c < "$f")
        sum=$(cksum < "$f" | awk '{print $1}')
        # Only compare against pack files of the same size (fast); names may contain spaces.
        hit=$(find "$HUMBLE" -type f -size "${size}c" \( -iname '*.png' -o -iname '*.wav' -o -iname '*.ogg' -o -iname '*.gif' \) -exec cksum {} + 2>/dev/null \
          | awk -v s="$sum" '$1 == s { $1 = ""; $2 = ""; sub(/^  /, ""); print; exit }')
        if [ -n "$hit" ]; then echo "check-staged: $f is a copy of $hit (bought pack)." >&2; bad=1; fi
      fi ;;
  esac
done
[ $bad -eq 0 ] || { echo "Unstage those files (git restore --staged <file>). Bought assets are packed into dist/ at build time." >&2; exit 1; }
exit 0
