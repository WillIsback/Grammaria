#!/usr/bin/env bash
# Valide .github/security-exceptions.yml : chaque entrée a id, raison, expire
# (AAAA-MM-JJ) et auteur ; une exception expirée fait échouer.
set -euo pipefail
f=${1:-.github/security-exceptions.yml}
awk -v jour="$(date -u +%F)" '
  function fin() { if (n && !(id && raison && auteur && expire ~ /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/)) { print "❌ entrée " n " incomplète (id, raison, expire AAAA-MM-JJ, auteur)"; ko = 1 }
                   if (n && expire != "" && expire < jour) { print "❌ " id " : expirée le " expire; ko = 1 } }
  /^ *- id:/ { fin(); n++; id = $0; raison = auteur = expire = "" ; sub(/^ *- id: */, "", id) }
  /^ *raison:/ { raison = 1 }
  /^ *auteur:/ { auteur = 1 }
  /^ *expire:/ { expire = $2; gsub(/"/, "", expire) }
  END { fin(); if (ko) exit 1; print "✅ " n + 0 " exception(s), aucune expirée" }' "$f"
