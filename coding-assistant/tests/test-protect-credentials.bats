#!/usr/bin/env bats

load helpers

setup() {
  setup_base
}

teardown() {
  teardown_base
}

PASSWORD_LINE='$password = "Hunter2Sup3rS3cret!";'

# =============================================================================
# Which commands are scanned, and what for
# =============================================================================

@test "hook: blocks staged credentials for every form of git commit" {
  local repo="$TEST_TMPDIR/repo"
  make_repo "$repo"
  echo "$PASSWORD_LINE" >> "$repo/a.php"
  git -C "$repo" add a.php
  local commands=(
    'git commit -m test'
    'git commit --amend'
    'npm test && git commit -m ok'
    '/usr/bin/git commit -m test'
    'git -C . commit -m test'
    'git -c user.name=x commit -m test'
    'bash -c "git commit -m test"'
    $'git commit -F - <<\'EOF\'\nmessage\nEOF'
  )
  for command in "${commands[@]}"; do
    run_credential_hook "$command" "$repo"
    [ "$status" -eq 2 ] || { echo "not blocked: $command"; return 1; }
  done
  for command in "git -C $repo commit -m x" "cd $repo && git commit -m x"; do
    run_credential_hook "$command" "$TEST_TMPDIR"
    [ "$status" -eq 2 ] || { echo "not blocked: $command"; return 1; }
  done
}

@test "hook: ignores other commands and tools" {
  local repo="$TEST_TMPDIR/repo"
  make_repo "$repo"
  echo "$PASSWORD_LINE" >> "$repo/a.php"
  git -C "$repo" add a.php
  for command in 'git push origin main' 'git status' 'echo git commit' 'echo "git commit -m x"' ''; do
    run_credential_hook "$command" "$repo"
    [ "$status" -eq 0 ] || { echo "blocked: $command"; return 1; }
  done
  run_credential_hook 'git commit -m x' "$repo" Read
  [ "$status" -eq 0 ]
}

@test "hook: unstaged changes count only when the command commits them" {
  local repo="$TEST_TMPDIR/repo"
  make_repo "$repo"
  echo "$PASSWORD_LINE" >> "$repo/a.php"
  for command in 'git commit -am x' 'git commit -a -m x' 'git commit --all -m x' 'git commit a.php -m x' \
    'git add a.php && git commit -m x' 'git add -A && git commit -m x'; do
    run_credential_hook "$command" "$repo"
    [ "$status" -eq 2 ] || { echo "not blocked: $command"; return 1; }
  done
  for command in 'git commit -m x' 'git commit -m a' 'git commit -ma' 'git add b.php && git commit -m x'; do
    run_credential_hook "$command" "$repo"
    [ "$status" -eq 0 ] || { echo "blocked: $command"; return 1; }
  done
}

@test "hook: scans untracked files added in the same command" {
  local repo="$TEST_TMPDIR/repo"
  make_repo "$repo"
  echo "$PASSWORD_LINE" > "$repo/new.php"
  run_credential_hook 'git add . && git commit -m x' "$repo"
  [ "$status" -eq 2 ]
  [[ "$output" == *"new.php"* ]]
  run_credential_hook 'git commit -am x' "$repo"
  [ "$status" -eq 0 ]
}

@test "hook: works with diff.noprefix set" {
  local repo="$TEST_TMPDIR/repo"
  make_repo "$repo"
  git -C "$repo" config diff.noprefix true
  echo "$PASSWORD_LINE" >> "$repo/a.php"
  git -C "$repo" add a.php
  run_credential_hook 'git commit -m x' "$repo"
  [ "$status" -eq 2 ]
  [[ "$output" == *"in a.php"* ]]
}

# =============================================================================
# Scanner detection tests — Phase 2: credential pattern matching
# =============================================================================

@test "scanner: detects AWS access key" {
  local diff=$'+++ b/src/config.js\n+AWS_KEY=AKIAIOSFODNN7EXAMPLE'
  run_credential_scanner "$diff"
  [ "$status" -eq 0 ]
  [[ "$output" == *'"found":true'* ]]
  [[ "$output" == *"AWS Access Key"* ]]
}

@test "scanner: detects GitHub personal access token" {
  local diff=$'+++ b/src/config.js\n+TOKEN=ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij'
  run_credential_scanner "$diff"
  [[ "$output" == *'"found":true'* ]]
  [[ "$output" == *"GitHub Personal Access Token"* ]]
}

@test "scanner: detects GitLab personal access token" {
  local diff=$'+++ b/src/config.js\n+TOKEN=glpat-ABCDEFGHIJKLMNOPQRSTUVWXYZab'
  run_credential_scanner "$diff"
  [[ "$output" == *'"found":true'* ]]
  [[ "$output" == *"GitLab Personal Access Token"* ]]
}

@test "scanner: detects Slack bot token" {
  local diff=$'+++ b/src/config.js\n+SLACK=xoxb-1234567890-9876543210-ABCDEFGHIJKLMNOPQRSTUVwx'
  run_credential_scanner "$diff"
  [[ "$output" == *'"found":true'* ]]
  [[ "$output" == *"Slack Bot Token"* ]]
}

@test "scanner: detects Stripe live secret key" {
  local diff=$'+++ b/src/config.js\n+STRIPE=sk_live_ABCDEFGHIJKLMNOPQRSTUVWXyz'
  run_credential_scanner "$diff"
  [[ "$output" == *'"found":true'* ]]
  [[ "$output" == *"Stripe Live Secret Key"* ]]
}

@test "scanner: detects private key header" {
  local diff=$'+++ b/src/key.pem\n+-----BEGIN RSA PRIVATE KEY-----'
  run_credential_scanner "$diff"
  [[ "$output" == *'"found":true'* ]]
  [[ "$output" == *"Private Key"* ]]
}

@test "scanner: detects database connection string" {
  local diff=$'+++ b/src/db.js\n+mysql://admin:secretpass@db.example.com/mydb'
  run_credential_scanner "$diff"
  [[ "$output" == *'"found":true'* ]]
  [[ "$output" == *"Database connection string"* ]]
}

@test "scanner: detects JWT token" {
  local diff=$'+++ b/src/auth.js\n+eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U'
  run_credential_scanner "$diff"
  [[ "$output" == *'"found":true'* ]]
  [[ "$output" == *"JWT Token"* ]]
}

@test "scanner: detects password assignment" {
  local diff=$'+++ b/src/config.js\n+password = \'myS3cretP@ss\''
  run_credential_scanner "$diff"
  [[ "$output" == *'"found":true'* ]]
  [[ "$output" == *"Password assignment"* ]]
}

@test "scanner: detects generic API key assignment" {
  local diff=$'+++ b/src/config.js\n+api_key = \'realvalue1234567890\''
  run_credential_scanner "$diff"
  [[ "$output" == *'"found":true'* ]]
  [[ "$output" == *"API Key/Secret"* ]]
}

# =============================================================================
# Scanner filter tests — false positive handling
# =============================================================================

@test "scanner: skips test files" {
  local diff=$'+++ b/tests/AuthTest.php\n+AKIAIOSFODNN7EXAMPLE'
  run_credential_scanner "$diff"
  [[ "$output" == *'"found":false'* ]]
}

@test "scanner: skips .example files" {
  local diff=$'+++ b/config.env.example\n+AKIAIOSFODNN7EXAMPLE'
  run_credential_scanner "$diff"
  [[ "$output" == *'"found":false'* ]]
}

@test "scanner: skips comment lines" {
  local diff=$'+++ b/src/config.js\n+# AKIAIOSFODNN7EXAMPLE'
  run_credential_scanner "$diff"
  [[ "$output" == *'"found":false'* ]]
}

@test "scanner: skips placeholder 'changeme'" {
  local diff=$'+++ b/src/config.js\n+api_key = \'changeme\''
  run_credential_scanner "$diff"
  [[ "$output" == *'"found":false'* ]]
}

@test "scanner: skips placeholder 'your-api-key'" {
  local diff=$'+++ b/src/config.js\n+api_key = \'your-api-key\''
  run_credential_scanner "$diff"
  [[ "$output" == *'"found":false'* ]]
}

@test "scanner: clean diff returns found false" {
  local diff=$'+++ b/src/app.js\n+console.log("hello world");'
  run_credential_scanner "$diff"
  [[ "$output" == *'"found":false'* ]]
  [[ "$output" == *'"findings":[]'* ]]
}

@test "scanner: redacts long values (6...4 format)" {
  local diff=$'+++ b/src/config.js\n+AKIAIOSFODNN7EXAMPLE'
  run_credential_scanner "$diff"
  # AKIAIOSFODNN7EXAMPLE = 20 chars → AKIAIO...MPLE
  [[ "$output" == *"AKIAIO...MPLE"* ]]
}

@test "scanner: detects multiple credentials in single diff" {
  local diff=$'+++ b/src/config.js\n+AKIAIOSFODNN7EXAMPLE\n+sk_live_ABCDEFGHIJKLMNOPQRSTUVWXyz'
  run_credential_scanner "$diff"
  [[ "$output" == *'"found":true'* ]]
  [[ "$output" == *"AWS Access Key"* ]]
  [[ "$output" == *"Stripe Live Secret Key"* ]]
}

# =============================================================================
# Array, JSON and config file shapes
# =============================================================================

@test "scanner: detects array, JSON and YAML shapes" {
  local diffs=(
    $'+++ b/config/database.php\n+    \'password\' => \'Hunter2Sup3rS3cret!\','
    $'+++ b/config/app.json\n+  "api_key": "abcd1234efgh5678ijkl"'
    $'+++ b/config/app.yaml\n+  password: Hunter2Sup3rS3cret!'
    $'+++ b/config/app.yml\n+DB_PASSWORD: "Hunter2Sup3rS3cret!"'
    $'+++ b/.env.production\n+DB_PASSWORD=Hunter2Sup3rS3cret'
    $'+++ b/src/latest/a.php\n+$password = "Hunter2Sup3rS3cret!";'
    $'+++ b/key.txt\n+-----BEGIN PRIVATE KEY-----'
  )
  for diff in "${diffs[@]}"; do
    run_credential_scanner "$diff"
    [[ "$output" == *'"found":true'* ]] || { echo "missed: $diff"; return 1; }
  done
}

@test "scanner: ignores rules, labels and references" {
  local diffs=(
    $'+++ b/app/Http/Requests/LoginRequest.php\n+\'password\' => \'required|string|min:8\','
    $'+++ b/app/Models/User.php\n+\'password\' => \'encrypted\','
    $'+++ b/lang/en/auth.php\n+\'password\' => \'The provided password is incorrect.\','
    $'+++ b/lang/de.json\n+"password": "Passwort eingeben"'
    $'+++ b/config/services.php\n+\'secret_key\' => \'services.stripe.secret\','
    $'+++ b/config/app.yaml\n+  password: ${DB_PASSWORD}'
    $'+++ b/config/packages/doctrine.yaml\n+  password: \'%env(DB_PASSWORD_2)%\''
    $'+++ b/deploy.yml\n+  password: "{{ vault_password_1 }}"'
    $'+++ b/src/Login.php\n+$password = $request->input(\'password\');'
  )
  for diff in "${diffs[@]}"; do
    run_credential_scanner "$diff"
    [[ "$output" == *'"found":false'* ]] || { echo "false positive: $diff -> $output"; return 1; }
  done
}
