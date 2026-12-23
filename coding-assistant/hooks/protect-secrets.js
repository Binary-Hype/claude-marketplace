#!/usr/bin/env node
/**
 * protect-secrets.js - PreToolUse hook for secret file protection
 *
 * Reads Claude Code hook JSON from stdin, extracts file paths from tool calls,
 * and checks them against a configurable deny/allow list. Returns exit code 2
 * with stderr message to block access.
 *
 * Covers .env files, SSH keys, PEM files, keystores, .npmrc, .netrc, vault
 * files, and more.
 *
 * Fail-closed: if the denylist or the input can't be read, the call is blocked.
 *
 * Bash commands are checked best effort (see lib/shell.js). Reads that never
 * name the file, such as `grep -r KEY .`, are not caught.
 *
 * Exit codes:
 *   0 = allow the tool call
 *   2 = block the tool call (stderr = reason shown to Claude)
 */

const fs = require('fs');
const path = require('path');
const { readStdinJSON, getCacheDir, matchesGlob, warn } = require('./lib/utils');
const { extractFilePaths } = require('./lib/shell');
const { merge } = require('./lib/merge-denylist');

/**
 * Load session override file (paths exempted by user).
 * Returns a Set of exempted paths/basenames.
 */
function loadOverrides() {
  const overrideFile = path.join(getCacheDir(), 'secret-overrides');
  const overrides = new Set();

  try {
    if (fs.existsSync(overrideFile)) {
      const content = fs.readFileSync(overrideFile, 'utf8');
      content.split('\n').filter(Boolean).forEach((entry) => overrides.add(entry));
    }
  } catch {
    // Ignore read errors
  }

  return overrides;
}

/** Match a deny/allow pattern: against the basename, or the path end if it has a slash. */
function matchesPath(filePath, pattern) {
  const depth = pattern.split('/').length;
  return matchesGlob(filePath.split('/').slice(-depth).join('/'), pattern);
}

/**
 * Check if a file path is denied.
 * Allow list takes precedence over deny list.
 * Session overrides take precedence over deny list.
 */
function isPathDenied(filePath, patterns, overrides) {
  if (!filePath) return { denied: false };

  const basename = path.basename(filePath);
  if (patterns.allow.some((pattern) => matchesPath(filePath, pattern))) return { denied: false };
  if (!patterns.deny.some((pattern) => matchesPath(filePath, pattern))) return { denied: false };
  if (overrides.has(filePath) || overrides.has(basename)) return { denied: false };
  return { denied: true, basename };
}

/** Expand `{a,b}` groups. */
function expandBraces(glob) {
  const m = /^(.*?)\{([^{}]*,[^{}]*)\}(.*)$/s.exec(glob);
  return m ? m[2].split(',').flatMap((part) => expandBraces(m[1] + part + m[3])) : [glob];
}

/**
 * Like isPathDenied, for a glob that selects files to read (`cat .env*`).
 * The glob is tested against sample names of the denied patterns. Broad globs
 * such as `*` or `*.json` pass: at least half of the name must be spelled out.
 */
function isGlobDenied(glob, patterns, overrides) {
  for (const variant of expandBraces(glob)) {
    const direct = isPathDenied(variant, patterns, overrides);
    if (direct.denied) return direct;

    const basename = path.basename(variant);
    const literal = basename.search(/[*?[]/);
    if (literal < 1) continue;
    for (const pattern of patterns.deny) {
      for (const sample of [pattern.replace(/\*/g, ''), pattern.replace(/\*/g, 'x')]) {
        if (literal * 2 < sample.length || !matchesGlob(sample, basename)) continue;
        const result = isPathDenied(sample, patterns, overrides);
        if (result.denied) return { denied: true, basename };
      }
    }
  }
  return { denied: false };
}

/**
 * Check if a Bash command is the exempt-secret command (should be allowed).
 */
function isExemptSecretCommand(command) {
  // Allow exempt-secret with simple arguments (no shell metacharacters)
  return /^\s*[\w/.-]*\/exempt-secret\s+[^\s;|&$()` ]+(\s+[^\s;|&$()` ]+)*\s*$/.test(command);
}

/**
 * Build the block message shown to Claude.
 */
function buildBlockMessage(basename, filePath) {
  const scriptDir = path.dirname(__filename || __dirname);
  const exemptCmd = path.join(scriptDir, 'bin', 'exempt-secret');

  return [
    `BLOCKED: Secret file access blocked: ${basename}`,
    `This file matches a secret/credential pattern in the denylist.`,
    `To grant temporary access for this session, ask the user for permission, then run:`,
    `${exemptCmd} ${filePath}`,
  ].join('\n');
}

async function main() {
  let input;
  try {
    input = await readStdinJSON();
  } catch (err) {
    if (err.code === 'EMPTY_STDIN') process.exit(0);
    throw err;
  }

  const toolName = input.tool_name || '';
  const toolInput = input.tool_input || {};

  // Only intercept file-related tools
  const interceptedTools = new Set(['Read', 'Edit', 'Write', 'Bash', 'Grep', 'Glob']);
  if (!interceptedTools.has(toolName)) {
    process.exit(0);
  }

  // Load patterns
  const patterns = merge();
  const overrides = loadOverrides();

  // Check based on tool type
  switch (toolName) {
    case 'Read':
    case 'Edit':
    case 'Write': {
      const filePath = toolInput.file_path || '';
      const result = isPathDenied(filePath, patterns, overrides);
      if (result.denied) {
        warn(buildBlockMessage(result.basename, filePath));
        process.exit(2);
      }
      break;
    }

    case 'Bash': {
      const command = toolInput.command || '';
      if (!command) break;

      // Allow exempt-secret command
      if (isExemptSecretCommand(command)) {
        process.exit(0);
      }

      for (const fp of extractFilePaths(command)) {
        const result = isGlobDenied(fp, patterns, overrides);
        if (result.denied) {
          warn(buildBlockMessage(result.basename, fp));
          process.exit(2);
        }
      }
      break;
    }

    case 'Grep': {
      const grepPath = toolInput.path || '';
      const result = isPathDenied(grepPath, patterns, overrides);
      if (result.denied) {
        warn(buildBlockMessage(result.basename, grepPath));
        process.exit(2);
      }
      const grepGlob = toolInput.glob || '';
      const globResult = grepGlob.startsWith('!')
        ? { denied: false }
        : isGlobDenied(grepGlob, patterns, overrides);
      if (globResult.denied) {
        warn(buildBlockMessage(globResult.basename, grepGlob));
        process.exit(2);
      }
      break;
    }

    case 'Glob': {
      const globPattern = toolInput.pattern || '';
      const globPath = toolInput.path || '';

      // Check if the glob pattern itself targets a secret file
      if (globPattern) {
        const patternBasename = path.basename(globPattern);
        const result = isPathDenied(patternBasename, patterns, overrides);
        if (result.denied) {
          warn(buildBlockMessage(result.basename, globPattern));
          process.exit(2);
        }
      }

      // Check the search path
      if (globPath) {
        const result = isPathDenied(globPath, patterns, overrides);
        if (result.denied) {
          warn(buildBlockMessage(result.basename, globPath));
          process.exit(2);
        }
      }
      break;
    }
  }

  // Allow
  process.exit(0);
}

main().catch((err) => {
  // Fail-closed on unexpected errors
  warn(`[protect-secrets] ERROR: ${err.message} — blocking as a safety measure.`);
  process.exit(2);
});
