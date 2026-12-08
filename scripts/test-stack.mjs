// All data lives in a freshly created test directory. Never reset an existing database.
import EmbeddedPostgres from 'embedded-postgres';
import { startTestStorage } from './test-storage.mjs';
import { SMTPServer } from 'smtp-server';
import { mkdtemp, mkdir, writeFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url),
  mode = process.argv[2] ?? 'all';
const root = await mkdtemp(join(tmpdir(), 'stello-it-'));
const freshPorts = async (n) => {
  const servers = [];
  for (let i = 0; i < n; i++) {
    const s = createServer();
    await new Promise((ok, no) => s.once('error', no).listen(0, '127.0.0.1', ok));
    servers.push(s);
  }
  const ports = servers.map((s) => s.address().port);
  await Promise.all(servers.map((s) => new Promise((ok) => s.close(ok))));
  return ports;
};
const [dbPort, s3Port, mailPort, apiPort, webPort, gatewayPort] = await freshPorts(6);
const pass = randomBytes(24).toString('hex');
const pg = new EmbeddedPostgres({
  databaseDir: join(root, 'pg'),
  port: dbPort,
  user: 'postgres',
  password: pass,
  authMethod: 'scram-sha-256',
  persistent: true,
  initdbFlags: ['--locale=C', '--encoding=UTF8'],
  postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
  onLog: () => {},
  onError: (e) => console.error(String(e)),
});
let closeStorage;
const mailDir = join(root, 'mail');
await mkdir(mailDir);
const smtp = new SMTPServer({
  authOptional: true,
  disabledCommands: ['AUTH', 'STARTTLS'],
  logger: false,
  onData(stream, session, done) {
    const parts = [];
    stream.on('data', (b) => parts.push(b));
    stream.on('end', () =>
      writeFile(join(mailDir, randomUUID() + '.eml'), Buffer.concat(parts)).then(() => done(), done),
    );
    stream.on('error', done);
  },
});
const env = {
  ...process.env,
  NODE_ENV: 'test',
  DATABASE_URL: `postgresql://postgres:${pass}@127.0.0.1:${dbPort}/stello_test`,
  PORT: String(apiPort),
  APP_ORIGIN: `http://127.0.0.1:${webPort}`,
  API_PROXY: `http://127.0.0.1:${apiPort}`,
  APP_KEY: randomBytes(32).toString('hex'),
  S3_ENDPOINT: `http://127.0.0.1:${s3Port}`,
  S3_REGION: 'us-east-1',
  S3_BUCKET: 'stello-private',
  S3_ACCESS_KEY: 'S3RVER',
  S3_SECRET_KEY: 'S3RVER',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: String(mailPort),
  SMTP_FROM: 'STELLO <studio@example.test>',
  SMTP_USER: '',
  SMTP_PASS: '',
  SCAN_MODE: 'development-unscanned',
  PAYMENTS: 'disabled',
  // Never inherit operator OAuth credentials; test traffic stays in the fixture.
  GOOGLE_CLIENT_ID: 'stello-test-client',
  GOOGLE_CLIENT_SECRET: randomBytes(24).toString('hex'),
  STELLO_DB_TEST: '1',
  TEST_GATEWAY_PORT: String(gatewayPort),
  TEST_MAIL_DIR: mailDir,
  TEST_WEB_PORT: String(webPort),
  TEST_WEB_DIST: join(root, 'web-dist'),
};
const run = (args, childEnv = env) =>
  new Promise((ok, no) => {
    const ch = spawn(process.execPath, args, { env: childEnv, stdio: 'inherit' });
    ch.once('error', no);
    ch.once('exit', (v) => (v === 0 ? ok() : no(Error(`Child exited ${v}`))));
  });
let pgUp = false,
  s3Up = false,
  mailUp = false;
try {
  await pg.initialise();
  await pg.start();
  pgUp = true;
  await pg.createDatabase('stello_test');
  closeStorage = await startTestStorage(s3Port);
  s3Up = true;
  await new Promise((ok, no) => {
    smtp.once('error', no);
    smtp.listen(mailPort, '127.0.0.1', ok);
  });
  mailUp = true;
  await run([require.resolve('prisma/build/index.js'), 'migrate', 'deploy']);
  if (mode !== 'e2e')
    await run([
      join(process.cwd(), 'node_modules', 'vitest', require('vitest/package.json').bin.vitest),
      'run',
    ]);
  if (mode !== 'integration') {
    await run(
      [
        join(process.cwd(), 'node_modules/vite/bin/vite.js'),
        'build',
        'client',
        '--config',
        'client/vite.config.ts',
        '--outDir',
        env.TEST_WEB_DIST,
      ],
      { ...env, NODE_ENV: 'production' },
    );
    await run([require.resolve('@playwright/test/cli'), 'test']);
  }
} finally {
  if (mailUp) await new Promise((ok) => smtp.close(ok));
  if (s3Up) await closeStorage();
  if (pgUp) await pg.stop();
  const entries = await readdir(root);
  if (entries.every((name) => ['pg', 'mail', 'web-dist'].includes(name)))
    await rm(root, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 });
  console.log('Disposable services stopped.');
}
