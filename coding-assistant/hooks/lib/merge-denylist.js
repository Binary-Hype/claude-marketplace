#!/usr/bin/env node
/**
 * Merge denylist configurations from 3 tiers.
 *
 * Runs on every hook call. The result is not cached: the project tier differs
 * per project, and edits to any tier must take effect at once.
 *
 * Tiers (patterns add up, allow wins over deny):
 *   1. Plugin defaults:  ${CLAUDE_PLUGIN_ROOT}/hooks/config/default-denylist.json
 *   2. Global user:      ~/.claude/security/denylist.json
 *   3. Per-project:      .claude/security/denylist.json (relative to CLAUDE_PROJECT_DIR or CWD)
 *
 * Supports two JSON formats:
 *   - Object: { "deny": [...], "allow": [...] }
 *   - Array:  [...] (treated as all-deny, no allow)
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

function loadConfig(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(content);

    if (Array.isArray(parsed)) {
      return { deny: parsed, allow: [] };
    }

    return {
      deny: Array.isArray(parsed.deny) ? parsed.deny : [],
      allow: Array.isArray(parsed.allow) ? parsed.allow : [],
    };
  } catch (err) {
    if (err.code !== 'ENOENT') {
      process.stderr.write(`[protect-secrets] WARNING: ignoring ${filePath}: ${err.message}\n`);
    }
    return null;
  }
}

function merge() {
  const denyPatterns = new Set();
  const allowPatterns = new Set();

  // Tier 1: Plugin defaults (required)
  const pluginRoot = process.env.CLAUDE_PLUGIN_ROOT || path.resolve(__dirname, '../..');
  const defaultPath = path.join(pluginRoot, 'hooks', 'config', 'default-denylist.json');
  const defaultConfig = loadConfig(defaultPath);

  if (!defaultConfig) {
    throw new Error(`Default denylist missing or invalid: ${defaultPath}`);
  }

  defaultConfig.deny.forEach((p) => denyPatterns.add(p));
  defaultConfig.allow.forEach((p) => allowPatterns.add(p));

  // Tier 2: Global user config (optional)
  const globalPath = path.join(os.homedir(), '.claude', 'security', 'denylist.json');
  const globalConfig = loadConfig(globalPath);
  if (globalConfig) {
    globalConfig.deny.forEach((p) => denyPatterns.add(p));
    globalConfig.allow.forEach((p) => allowPatterns.add(p));
  }

  // Tier 3: Per-project config (optional)
  const projectPath = path.join(process.env.CLAUDE_PROJECT_DIR || process.cwd(), '.claude', 'security', 'denylist.json');
  const projectConfig = loadConfig(projectPath);
  if (projectConfig) {
    projectConfig.deny.forEach((p) => denyPatterns.add(p));
    projectConfig.allow.forEach((p) => allowPatterns.add(p));
  }

  return { deny: [...denyPatterns], allow: [...allowPatterns] };
}

// Run if called directly
if (require.main === module) {
  const result = merge();
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

module.exports = { merge };
