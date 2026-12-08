#!/usr/bin/env bash
set -euo pipefail

# Requires existing status-check protection and an administrator's gh credentials.
# Run CI first so GitHub can bind the new check to its recent provider. Do not edit
# branch protection concurrently: this API replaces the checks array from our read.
# This helper never creates/replaces broad protection rules or repository settings.
endpoint='repos/davidav5000/team7repo/branches/main/protection/required_status_checks'

if ! status_checks=$(gh api --method GET "$endpoint" \
  -H 'Accept: application/vnd.github+json' \
  -H 'X-GitHub-Api-Version: 2026-03-10'); then
  echo 'Cannot read existing status-check protection. Ask a repository administrator to verify access and enable protection; no changes were attempted.' >&2
  exit 1
fi

if ! payload=$(CURRENT_STATUS_CHECKS="$status_checks" node <<'NODE'
try {
  const current = JSON.parse(process.env.CURRENT_STATUS_CHECKS);
  const validContext = (value) => typeof value === 'string' && value.trim() !== '';
  if (
    !current || typeof current.strict !== 'boolean' ||
    !Array.isArray(current.contexts) || !current.contexts.every(validContext) ||
    !Array.isArray(current.checks) ||
    !current.checks.every((check) => check && validContext(check.context) &&
      (check.app_id === null || check.app_id === -1 ||
        (Number.isInteger(check.app_id) && check.app_id > 0)))
  ) throw new Error('Incomplete status-check protection');

  const contexts = new Set(current.contexts);
  const checkContexts = new Set(current.checks.map((check) => check.context));
  if (contexts.size !== checkContexts.size ||
    [...contexts].some((context) => !checkContexts.has(context))) {
    throw new Error('Inconsistent status-check protection');
  }

  if (!checkContexts.has('Test and lint')) {
    const checks = current.checks.map(({ context, app_id }) => ({
      context,
      // GET uses null for any app; PATCH uses -1. Never drop an existing binding.
      app_id: app_id === null ? -1 : app_id,
    }));
    checks.push({ context: 'Test and lint' });
    process.stdout.write(JSON.stringify({ strict: current.strict, checks }));
  }
} catch {
  console.error('Cannot safely preserve existing checks and app bindings. No changes were attempted; ask an administrator to inspect the protection response.');
  process.exitCode = 1;
}
NODE
); then
  exit 1
fi

if [[ -z "$payload" ]]; then
  echo 'Test and lint is already required; no changes needed.'
  exit 0
fi

if ! printf '%s' "$payload" | gh api --method PATCH "$endpoint" \
  -H 'Accept: application/vnd.github+json' \
  -H 'X-GitHub-Api-Version: 2026-03-10' --input - >/dev/null; then
  echo 'Could not confirm the status-check update. Repository administrator permission is required; inspect the current checks before retrying.' >&2
  exit 1
fi

echo 'Test and lint is now required; existing checks and unrelated settings were preserved.'
