import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'cli.mjs');

function run(args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { cwd });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`timed out: ${args.join(' ')}`));
    }, 10000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.stdin.end();
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function withCwd(fn) {
  const cwd = await mkdtemp(join(tmpdir(), 'tainacan-skills-'));
  try {
    await fn(cwd);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

test('install writes both directories', async () => {
  await withCwd(async (cwd) => {
    const result = await run(['install', 'tainacan-developer'], cwd);
    assert.equal(result.code, 0);
    assert.match(result.stdout, /Done\./);
    assert.equal(await exists(join(cwd, '.agents/skills/tainacan-developer/SKILL.md')), true);
    assert.equal(await exists(join(cwd, '.claude/skills/tainacan-developer/SKILL.md')), true);
  });
});

test('a missing skill fails once and skips Done', async () => {
  await withCwd(async (cwd) => {
    const result = await run(['install', 'does-not-exist'], cwd);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /Skill "does-not-exist" not found/);
    assert.doesNotMatch(result.stdout, /Done\./);
    assert.equal(await exists(join(cwd, '.agents')), false);
    assert.equal(await exists(join(cwd, '.claude')), false);
  });
});

test('a mix reports the missing skill once per run', async () => {
  await withCwd(async (cwd) => {
    const result = await run(['install', 'tainacan-developer', 'does-not-exist'], cwd);
    assert.equal(result.code, 1);
    assert.equal((result.stderr.match(/does-not-exist/g) || []).length, 1);
    assert.doesNotMatch(result.stdout, /Done\./);
    assert.equal(await exists(join(cwd, '.agents/skills/tainacan-developer/SKILL.md')), true);
    assert.equal(await exists(join(cwd, '.claude/skills/tainacan-developer/SKILL.md')), true);
  });
});

test('a path skill name writes nothing', async () => {
  await withCwd(async (cwd) => {
    const result = await run(['install', '..', 'tainacan-developer'], cwd);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /Skill name "\.\." is not valid/);
    assert.doesNotMatch(result.stdout, /Done\./);
    assert.equal(await exists(join(cwd, '.agents')), false);
    assert.equal(await exists(join(cwd, '.claude')), false);
  });
});

test('a slash in the skill name writes nothing', async () => {
  await withCwd(async (cwd) => {
    const result = await run(['install', 'tainacan-developer/SKILL.md'], cwd);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /is not valid/);
    assert.equal(await exists(join(cwd, '.agents')), false);
  });
});

test('an unknown tool next to all writes nothing', async () => {
  await withCwd(async (cwd) => {
    const result = await run(['install', '--tools=all,bogus', 'tainacan-developer'], cwd);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /Unknown tool "bogus"/);
    assert.equal(await exists(join(cwd, '.agents')), false);
    assert.equal(await exists(join(cwd, '.claude')), false);
  });
});

test('an empty tools value writes nothing', async () => {
  await withCwd(async (cwd) => {
    const result = await run(['install', '--tools=', 'tainacan-developer'], cwd);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /--tools needs a value/);
    assert.equal(await exists(join(cwd, '.agents')), false);
  });
});
