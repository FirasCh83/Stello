import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
// Exclusive creation: never replace someone’s settings or disclose generated credentials.
const template = await readFile(new URL('../.env.example', import.meta.url), 'utf8');
let content = template;
for (const placeholder of [
  'local-database-password',
  'storage-access-key',
  'storage-secret-key',
  '64-hex-characters-from-32-random-bytes',
]) {
  content = content.replaceAll(
    `<${placeholder}>`,
    randomBytes(placeholder.startsWith('64-') ? 32 : 18).toString('hex'),
  );
}
try {
  await writeFile(new URL('../.env', import.meta.url), content, { flag: 'wx', mode: 0o600 });
  console.log('Created local-only .env with random values. Do not commit or share it.');
} catch (e) {
  if (e.code !== 'EEXIST') throw e;
  console.log('Existing .env preserved.');
}
