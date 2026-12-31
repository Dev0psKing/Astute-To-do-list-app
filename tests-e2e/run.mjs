// Layer 2-5 Playwright harness runner: migrate + seed a throwaway SQLite DB,
// serve the app locally, run S1-S7, then shut down and delete the DB.
// Browser: bundled Chromium (`npx playwright install chromium`) or system
// Edge fallback (see harness.mjs). Usage: npm run test:e2e
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dbPath = path.join(root, 'tests-e2e', 'e2e.sqlite3');
const python = process.env.PYTHON
  || (process.platform === 'win32' && fs.existsSync(path.join(root, '.venv', 'Scripts', 'python.exe'))
    ? path.join(root, '.venv', 'Scripts', 'python.exe')
    : process.platform === 'win32' ? 'python' : 'python3');

const env = {
  ...process.env,
  DATABASE_URL: `sqlite:///${dbPath.replaceAll('\\', '/')}`,
  DEBUG: 'True',
  SECRET_KEY: 'e2e-harness',
  ALLOWED_HOSTS: '127.0.0.1,localhost',
  // Hermetic: local test runs must never spend real sending quota.
  EMAIL_BACKEND: 'django.core.mail.backends.console.EmailBackend',
  RESEND_API_KEY: '',
};

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: root, env, stdio: 'inherit', ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} exited ${r.status}`);
}

async function waitForPort(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url, { redirect: 'manual' });
      if (res.status < 500) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('server did not come up');
}

let server = null;
let exitCode = 0;
try {
  fs.rmSync(dbPath, { force: true });
  run(python, ['-B', 'manage.py', 'migrate', '--run-syncdb', '--verbosity=0']);
  run(python, ['-B', 'tests-e2e/seed.py']);
  server = spawn(python, ['-B', 'manage.py', 'runserver', '127.0.0.1:8765', '--noreload'], {
    cwd: root, env, stdio: 'ignore',
  });
  await waitForPort('http://127.0.0.1:8765/accounts/login/');
  const allSpecs = ['s1-focus', 's2-pin', 's3-identity', 's4-dnd', 's5-revocation', 's6-copy', 's7-preset', 's8-fonts', 's9-drawer-focus', 's10-responsive', 's11-offline'];
  const specs = process.env.E2E_SPECS
    ? process.env.E2E_SPECS.split(',').map((spec) => spec.trim()).filter(Boolean)
    : allSpecs;
  for (const spec of specs) {
    console.log(`\n===== ${spec} =====`);
    const r = spawnSync(process.execPath, [`tests-e2e/${spec}.spec.mjs`], { cwd: root, stdio: 'inherit' });
    if (r.status !== 0) exitCode = 1;
  }
} catch (err) {
  console.error('HARNESS_ERROR', String(err).slice(0, 500));
  exitCode = 2;
} finally {
  if (server) server.kill();
  await new Promise((r) => setTimeout(r, 800));
  for (let attempt = 0; attempt < 6; attempt++) {
    try { fs.rmSync(dbPath, { force: true }); break; }
    catch { await new Promise((r) => setTimeout(r, 500)); }
  }
}
console.log(`\nE2E_HARNESS ${exitCode === 0 ? 'PASS' : 'FAIL'} (exit ${exitCode})`);
process.exit(exitCode);
