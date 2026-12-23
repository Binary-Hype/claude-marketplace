#!/usr/bin/env node
/**
 * PreToolUse hook: blocks Write calls that create very long source files.
 *
 * Documentation, data and lock files are exempt. CLAUDE_MAX_FILE_LINES changes
 * the limit (default 800); 0 turns the check off. Fails open on errors.
 */

const path = require('path');
const { readStdinJSON, warn } = require('./lib/utils');

const DEFAULT_MAX = 800;
const EXEMPT = new Set([
  '.md', '.mdx', '.txt', '.rst', '.json', '.jsonl', '.csv', '.tsv', '.xml', '.xlf',
  '.yaml', '.yml', '.svg', '.sql', '.lock', '.po', '.pot',
]);

readStdinJSON().then((input) => {
  const { file_path: filePath = '', content = '' } = input.tool_input || {};
  const configured = Number.parseInt(process.env.CLAUDE_MAX_FILE_LINES, 10);
  const max = configured >= 0 ? configured : DEFAULT_MAX;
  if (max === 0 || EXEMPT.has(path.extname(filePath).toLowerCase())) return;

  const lines = content.split('\n').length;
  if (lines > max) {
    warn(`[Hook] BLOCKED: File has ${lines} lines (max ${max}). Split into smaller modules. ` +
      'If the file must stay whole, the user can set CLAUDE_MAX_FILE_LINES (0 = off).');
    process.exitCode = 2;
  }
}).catch(() => {});
