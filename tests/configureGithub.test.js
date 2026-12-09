const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const scriptPath = path.join(__dirname, '../scripts/configure-github.sh');
const endpoint =
  'repos/davidav5000/team7repo/branches/main/protection/required_status_checks';
const shellPath =
  process.platform === 'win32'
    ? path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git/bin/bash.exe')
    : 'bash';
const shellFile = (value) => value.replaceAll('\\', '/');

function run({ protection, raw, readExit = 0, writeExit = 0 }) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'campus-gh-test-'));
  try {
    const fixture = path.join(directory, 'fixture.json');
    const callsFile = path.join(directory, 'calls.jsonl');
    const mockFile = path.join(directory, 'mock-gh.cjs');
    fs.writeFileSync(
      fixture,
      JSON.stringify({ raw: raw ?? JSON.stringify(protection), readExit, writeExit }),
    );
    fs.writeFileSync(
      mockFile,
      `const fs = require('node:fs');
const fixture = JSON.parse(fs.readFileSync(process.env.GH_TEST_FIXTURE, 'utf8'));
const args = process.argv.slice(2);
const method = args[args.indexOf('--method') + 1];
const input = args.includes('--input') ? fs.readFileSync(0, 'utf8') : '';
fs.appendFileSync(process.env.GH_TEST_CALLS, JSON.stringify({ args, method, input }) + '\\n');
if (method === 'GET') {
  if (fixture.readExit) process.stderr.write('mock gh: read denied or not found');
  else process.stdout.write(fixture.raw);
  process.exitCode = fixture.readExit;
} else if (method === 'PATCH') {
  if (fixture.writeExit) process.stderr.write('mock gh: write denied');
  process.exitCode = fixture.writeExit;
} else {
  process.stderr.write('Unexpected mocked API operation');
  process.exitCode = 99;
}
`,
    );
    // The shell function always intercepts gh, including every future invocation.
    // It cannot fall through to an installed/authenticated GitHub CLI.
    const result = spawnSync(
      shellPath,
      [
        '--noprofile',
        '--norc',
        '-c',
        `gh() { "$GH_TEST_NODE" "$GH_TEST_MOCK" "$@"; }
export -f gh
source "$GH_TEST_SCRIPT"`,
      ],
      {
        encoding: 'utf8',
        timeout: 10000,
        env: {
          ...process.env,
          BASH_ENV: '',
          ENV: '',
          GH_TOKEN: '',
          GITHUB_TOKEN: '',
          GH_TEST_NODE: shellFile(process.execPath),
          GH_TEST_MOCK: shellFile(mockFile),
          GH_TEST_SCRIPT: shellFile(scriptPath),
          GH_TEST_FIXTURE: fixture,
          GH_TEST_CALLS: callsFile,
        },
      },
    );
    if (result.error) throw result.error;
    const calls = fs.existsSync(callsFile)
      ? fs
          .readFileSync(callsFile, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
      : [];
    return { ...result, calls };
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

test.each([true, false])(
  'adds CI while preserving strict=%s and every existing application binding',
  (strict) => {
    const result = run({
      protection: {
        strict,
        contexts: ['Security scan', 'Legacy build', 'External review'],
        checks: [
          { context: 'Security scan', app_id: 12345 },
          { context: 'Legacy build', app_id: null },
          { context: 'External review', app_id: -1 },
        ],
      },
    });
    expect(result.status).toBe(0);
    expect(result.calls.map((call) => call.method)).toEqual(['GET', 'PATCH']);
    for (const call of result.calls) expect(call.args[3]).toBe(endpoint);
    expect(JSON.parse(result.calls[1].input)).toEqual({
      strict,
      checks: [
        { context: 'Security scan', app_id: 12345 },
        { context: 'Legacy build', app_id: -1 },
        { context: 'External review', app_id: -1 },
        { context: 'Test and lint' },
      ],
    });
  },
);

test('an existing CI requirement is a read-only no-op with its binding intact', () => {
  const result = run({
    protection: {
      strict: true,
      contexts: ['Test and lint'],
      checks: [{ context: 'Test and lint', app_id: 15368 }],
    },
  });
  expect(result.status).toBe(0);
  expect(result.calls.map((call) => call.method)).toEqual(['GET']);
  expect(result.stdout).toContain('already required');
});

test.each([403, 404])('a failed %s protection read cannot mutate settings', (status) => {
  const result = run({ raw: `{"message":"HTTP ${status}"}`, readExit: 1 });
  expect(result.status).not.toBe(0);
  expect(result.calls.map((call) => call.method)).toEqual(['GET']);
  expect(result.stderr).toContain('no changes were attempted');
  expect(result.stderr).toContain('administrator');
});

test.each([
  'invalid JSON',
  'null',
  '{}',
  JSON.stringify({ strict: true, contexts: ['Legacy build'] }),
  JSON.stringify({ strict: 'true', contexts: [], checks: [] }),
  JSON.stringify({ strict: true, contexts: ['Missing check'], checks: [] }),
  JSON.stringify({
    strict: true,
    contexts: [],
    checks: [{ context: 'Unlisted check', app_id: 1 }],
  }),
  JSON.stringify({
    strict: true,
    contexts: ['Unknown binding'],
    checks: [{ context: 'Unknown binding' }],
  }),
  JSON.stringify({
    strict: true,
    contexts: ['Invalid binding'],
    checks: [{ context: 'Invalid binding', app_id: false }],
  }),
])('an incomplete or invalid protection response fails closed: %s', (raw) => {
  const result = run({ raw });
  expect(result.status).not.toBe(0);
  expect(result.calls.map((call) => call.method)).toEqual(['GET']);
  expect(result.stderr).toContain('Cannot safely preserve');
});

test('a denied scoped update fails clearly without trying any other mutation', () => {
  const result = run({
    protection: { strict: false, contexts: [], checks: [] },
    writeExit: 1,
  });
  expect(result.status).not.toBe(0);
  expect(result.calls.map((call) => call.method)).toEqual(['GET', 'PATCH']);
  expect(result.calls[1].args).toContain(endpoint);
  expect(result.stderr).toContain('administrator permission is required');
});
