#!/usr/bin/env node
'use strict';

/**
 * PreToolUse hook: keeps the Archidekt login token and password out of the Claude session.
 *
 * Blocks (exit 2):
 * - Read/Edit/Write/Grep/Glob on the archidekt CLI's config directory or credentials file
 * - Bash commands that touch that directory or file
 * - Bash commands that run `archidekt login` (the user logs in in their own terminal)
 * - Bash commands that call Archidekt's auth endpoints (/api/rest-auth/) directly
 *
 * Best effort: a determined command can still reach the file indirectly. The archidekt CLI
 * itself never prints the token; this hook covers the obvious direct paths.
 * Fails open on malformed input, like the other non-config hooks in this marketplace.
 */

const CREDENTIAL_PATH = /(^|[\\/])\.config[\\/]archidekt([\\/]|$)|(^|[\\/])archidekt[\\/]credentials\.json\b/;
const LOGIN_COMMAND = /(^|[;&|(`\s])(\S*[\\/])?archidekt\s+login\b/;
const AUTH_ENDPOINT = /archidekt\.com\/api\/rest-auth\//i;

function block(reason) {
  process.stderr.write(
    `[protect-archidekt-auth] BLOCKED: ${reason}\n` +
      'The Archidekt login stays out of this session. Use the archidekt CLI commands ' +
      '(list, add, remove, set-qty, set-printing, apply); if it reports that you are not ' +
      'logged in, ask the user to run "archidekt login" in their own terminal.\n'
  );
  process.exit(2);
}

function check(toolName, toolInput) {
  if (toolName === 'Bash') {
    const command = String(toolInput.command || '');
    if (CREDENTIAL_PATH.test(command)) block('command touches the archidekt credentials.');
    if (LOGIN_COMMAND.test(command)) block('"archidekt login" must be run by the user, not by Claude.');
    if (AUTH_ENDPOINT.test(command)) block('direct calls to Archidekt auth endpoints are not allowed.');
    return;
  }

  const paths = [toolInput.file_path, toolInput.path, toolInput.pattern, toolInput.glob];
  for (const p of paths) {
    if (typeof p === 'string' && CREDENTIAL_PATH.test(p)) {
      block(`access to ${p} is not allowed.`);
    }
  }
}

let data = '';
process.stdin.on('data', (chunk) => (data += chunk));
process.stdin.on('end', () => {
  let input;
  try {
    input = JSON.parse(data);
  } catch {
    process.exit(0);
  }
  const toolName = input.tool_name || '';
  if (!['Read', 'Edit', 'Write', 'Bash', 'Grep', 'Glob'].includes(toolName)) process.exit(0);
  // Grep's `pattern` is a regex over file contents, not a path: only check its path/glob.
  const toolInput = { ...(input.tool_input || {}) };
  if (toolName === 'Grep') delete toolInput.pattern;
  check(toolName, toolInput);
  process.exit(0);
});
