#!/usr/bin/env bash
# Shared test helpers for Bats test suite

setup_base() {
  export REPO_ROOT
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/.." && pwd)"

  export TEST_TMPDIR
  TEST_TMPDIR="$(mktemp -d)"

  # Override HOME so tests don't touch real user config
  export ORIGINAL_HOME="$HOME"
  export HOME="$TEST_TMPDIR/home"
  mkdir -p "$HOME/.claude/security"

  # Use a test-specific cache dir (isolated per test)
  export CACHE_DIR="$TEST_TMPDIR/cache"
  mkdir -p "$CACHE_DIR"
  export CLAUDE_SECURITY_CACHE_DIR="$CACHE_DIR"

  # Set plugin root for hooks
  export CLAUDE_PLUGIN_ROOT="$REPO_ROOT"

  # Settings of the surrounding session must not leak into the tests
  unset CLAUDE_PROJECT_DIR CLAUDE_MAX_FILE_LINES
}

teardown_base() {
  rm -rf "$TEST_TMPDIR"
  export HOME="$ORIGINAL_HOME"
}

# Run protect-secrets.js with a JSON payload
run_secret_hook() {
  local payload="$1"
  run bash -c 'printf "%s" "$1" | CLAUDE_SECURITY_CACHE_DIR="$CLAUDE_SECURITY_CACHE_DIR" CLAUDE_PLUGIN_ROOT="$CLAUDE_PLUGIN_ROOT" HOME="$HOME" node "$2/hooks/protect-secrets.js"' _ "$payload" "$REPO_ROOT"
}

# Run protect-secrets.js for a Bash command
run_secret_bash() {
  run_secret_hook "$(node -e 'console.log(JSON.stringify({tool_name:"Bash",tool_input:{command:process.argv[1]}}))' -- "$1")"
}

# Run the large file blocker
run_file_size_blocker() {
  local payload="$1"
  run bash -c 'printf "%s" "$1" | node "$2/hooks/large-file-blocker.js"' _ "$payload" "$REPO_ROOT"
}

# --- protect-credentials.js helpers ---

# Run the scanner on a unified diff; prints JSON {found, findings}
run_credential_scanner() {
  run node -e '
    const { addedLines, scan } = require(process.argv[1] + "/hooks/lib/credential-scanner");
    const findings = scan(addedLines(process.argv[2]));
    console.log(JSON.stringify({ found: findings.length > 0, findings }));
  ' -- "$REPO_ROOT" "$1"
}

# Run the whole hook for command $1 in directory $2, as tool $3 (default Bash)
run_credential_hook() {
  local payload
  payload=$(node -e '
    const [command, cwd, tool] = process.argv.slice(1);
    console.log(JSON.stringify({ tool_name: tool, cwd, tool_input: { command } }));
  ' -- "$1" "$2" "${3:-Bash}")
  run bash -c 'printf "%s" "$1" | node "$2/hooks/protect-credentials.js"' _ "$payload" "$REPO_ROOT"
}

# Create a git repo with one commit in $1
make_repo() {
  mkdir -p "$1"
  git -C "$1" init -q
  git -C "$1" config user.email test@example.com
  git -C "$1" config user.name test
  printf '<?php\n' > "$1/a.php"
  git -C "$1" add -A
  git -C "$1" commit -qm init
}

# --- merge-denylist.js helper ---

# Run merge-denylist.js with test environment
# $1 = project dir (default: $TEST_TMPDIR), $2 = plugin root (default: $REPO_ROOT)
run_merge_denylist() {
  local project_dir="${1:-$TEST_TMPDIR}"
  local plugin_root="${2:-$REPO_ROOT}"
  run bash -c 'cd "$1" && CLAUDE_PLUGIN_ROOT="$2" HOME="$3" node "$4/hooks/lib/merge-denylist.js"' \
    _ "$project_dir" "$plugin_root" "$HOME" "$REPO_ROOT"
}

# --- utils.js helper ---

# Evaluate a Node.js expression with utils.js loaded
# Writes expression to temp file to avoid shell quoting issues
run_utils_eval() {
  local expr="$1"
  local script_file
  script_file=$(mktemp)
  cat > "$script_file" <<UTILEOF
const utils = require('$REPO_ROOT/hooks/lib/utils');
$expr
UTILEOF
  run bash -c 'CLAUDE_SECURITY_CACHE_DIR="$1" node "$2"' _ "$CACHE_DIR" "$script_file"
  rm -f "$script_file"
}

# --- exempt-secret helper ---

# Run exempt-secret CLI with arguments
run_exempt_secret() {
  run node "$REPO_ROOT/hooks/bin/exempt-secret" "$@"
}
