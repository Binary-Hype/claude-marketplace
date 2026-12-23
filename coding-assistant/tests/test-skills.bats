#!/usr/bin/env bats
# Checks every skill in the marketplace, not only this plugin's.

setup() {
  MARKETPLACE="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
}

frontmatter() {
  awk '/^---$/ { if (++n == 2) exit; next } n == 1' "$1"
}

# The description, with block scalars joined into one line
description() {
  frontmatter "$1" | awk '
    /^description:/ { on = 1; sub(/^description: *[|>]?-? */, ""); text = $0; next }
    on && /^[^ ]/ { exit }
    on { sub(/^ +/, " "); text = text $0 }
    END { print text }'
}

@test "skill names match their folders" {
  for file in "$MARKETPLACE"/*/skills/*/SKILL.md; do
    [ "$(head -1 "$file")" = "---" ] || { echo "no frontmatter: $file"; return 1; }
    name=$(frontmatter "$file" | sed -n 's/^name: *//p')
    [ "$name" = "$(basename "$(dirname "$file")")" ] || { echo "wrong name '$name': $file"; return 1; }
  done
}

@test "skill descriptions are present and within the listing limit" {
  for file in "$MARKETPLACE"/*/skills/*/SKILL.md; do
    length=$(description "$file" | wc -m)
    [ "$length" -gt 40 ] || { echo "description missing: $file"; return 1; }
    [ "$length" -le 1024 ] || { echo "description too long ($length): $file"; return 1; }
  done
}

@test "skills Claude may invoke say when to use them" {
  for file in "$MARKETPLACE"/*/skills/*/SKILL.md; do
    frontmatter "$file" | grep -q '^disable-model-invocation: true' && continue
    description "$file" | grep -qiE 'use ([a-z]+ )?when' || { echo "no trigger: $file"; return 1; }
  done
}

@test "one-line descriptions are valid YAML (no colon followed by a space)" {
  for file in "$MARKETPLACE"/*/skills/*/SKILL.md "$MARKETPLACE"/*/agents/*.md; do
    [ -f "$file" ] || continue
    if frontmatter "$file" | grep -E '^description: *[^|> "'"'"']' | sed 's/^description://' | grep -q ': '; then
      echo "quote it or use a block scalar: $file"
      return 1
    fi
  done
}

@test "SKILL.md files stay under 500 lines" {
  for file in "$MARKETPLACE"/*/skills/*/SKILL.md; do
    lines=$(wc -l < "$file")
    [ "$lines" -lt 500 ] || { echo "$lines lines: $file"; return 1; }
  done
}

@test "relative links in skills point to existing files" {
  for file in "$MARKETPLACE"/*/skills/*/*.md; do
    for link in $(grep -oE '\]\([A-Za-z0-9_./-]+\)' "$file" | sed 's/^](//; s/)$//'); do
      [ -e "$(dirname "$file")/$link" ] || { echo "broken link $link in $file"; return 1; }
    done
  done
}

@test "README and AGENTS.md list every skill" {
  for dir in "$MARKETPLACE"/*/skills/*/; do
    skill=$(basename "$dir")
    grep -q "/$skill\`" "$MARKETPLACE/README.md" || { echo "missing in README.md: $skill"; return 1; }
    grep -q "\*\*$skill\*\*" "$MARKETPLACE/AGENTS.md" || { echo "missing in AGENTS.md: $skill"; return 1; }
  done
}

@test "plugin versions live only in plugin.json" {
  ! grep -q '"version"' "$MARKETPLACE/.claude-plugin/marketplace.json"
  for manifest in "$MARKETPLACE"/*/.claude-plugin/plugin.json; do
    grep -qE '"version": "[0-9]+\.[0-9]+\.[0-9]+"' "$manifest" || { echo "no version: $manifest"; return 1; }
  done
}
