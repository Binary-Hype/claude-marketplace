#!/usr/bin/env bats

setup() {
  PLUGIN_ROOT="$(cd "$BATS_TEST_DIRNAME/.." && pwd)"
}

run_hook() {
  run bash -c 'printf "%s" "$1" | node "$2/hooks/protect-archidekt-auth.js"' _ "$1" "$PLUGIN_ROOT"
}

# --- Blocked ---

@test "blocks Read of the credentials file" {
  run_hook '{"tool_name":"Read","tool_input":{"file_path":"/Users/me/.config/archidekt/credentials.json"}}'
  [ "$status" -eq 2 ]
  [[ "$output" == *"BLOCKED"* ]]
}

@test "blocks Read of credentials under a custom XDG_CONFIG_HOME" {
  run_hook '{"tool_name":"Read","tool_input":{"file_path":"/tmp/xdg/archidekt/credentials.json"}}'
  [ "$status" -eq 2 ]
}

@test "blocks Glob over the config directory" {
  run_hook '{"tool_name":"Glob","tool_input":{"pattern":"*","path":"/Users/me/.config/archidekt"}}'
  [ "$status" -eq 2 ]
}

@test "blocks Grep inside the config directory" {
  run_hook '{"tool_name":"Grep","tool_input":{"pattern":"token","path":"/Users/me/.config/archidekt/"}}'
  [ "$status" -eq 2 ]
}

@test "blocks cat of the credentials file" {
  run_hook '{"tool_name":"Bash","tool_input":{"command":"cat ~/.config/archidekt/credentials.json"}}'
  [ "$status" -eq 2 ]
}

@test "blocks archidekt login" {
  run_hook '{"tool_name":"Bash","tool_input":{"command":"archidekt login --username me"}}'
  [ "$status" -eq 2 ]
  [[ "$output" == *"own terminal"* ]]
}

@test "blocks archidekt login after another command" {
  run_hook '{"tool_name":"Bash","tool_input":{"command":"archidekt logout && archidekt login"}}'
  [ "$status" -eq 2 ]
}

@test "blocks archidekt login called by path" {
  run_hook '{"tool_name":"Bash","tool_input":{"command":"/usr/local/bin/archidekt login"}}'
  [ "$status" -eq 2 ]
}

@test "blocks direct calls to the auth endpoints" {
  run_hook '{"tool_name":"Bash","tool_input":{"command":"curl -X POST https://archidekt.com/api/rest-auth/login/ -d @creds"}}'
  [ "$status" -eq 2 ]
}

# --- Allowed ---

@test "allows a test config directory" {
  run_hook '{"tool_name":"Bash","tool_input":{"command":"ARCHIDEKT_CONFIG_DIR=/tmp/x archidekt whoami"}}'
  [ "$status" -eq 0 ]
}

@test "allows archidekt list" {
  run_hook '{"tool_name":"Bash","tool_input":{"command":"archidekt list 22729954 --json"}}'
  [ "$status" -eq 0 ]
}

@test "allows archidekt whoami and logout" {
  run_hook '{"tool_name":"Bash","tool_input":{"command":"archidekt whoami --json; archidekt logout"}}'
  [ "$status" -eq 0 ]
}

@test "allows public card search with curl" {
  run_hook '{"tool_name":"Bash","tool_input":{"command":"curl -s https://archidekt.com/api/cards/v2/?name=Sol%20Ring&exact"}}'
  [ "$status" -eq 0 ]
}

@test "allows working on the archidekt-cli source code" {
  run_hook '{"tool_name":"Edit","tool_input":{"file_path":"/Users/me/Projects/archidekt-cli/src/credentials.js"}}'
  [ "$status" -eq 0 ]
}

@test "allows Grep for the word credentials in a project" {
  run_hook '{"tool_name":"Grep","tool_input":{"pattern":"archidekt/credentials.json","path":"/Users/me/Projects/archidekt-cli"}}'
  [ "$status" -eq 0 ]
}

@test "ignores other tools" {
  run_hook '{"tool_name":"WebFetch","tool_input":{"url":"https://archidekt.com/api/rest-auth/login/"}}'
  [ "$status" -eq 0 ]
}

@test "fails open on malformed input" {
  run_hook 'not json'
  [ "$status" -eq 0 ]
}
