import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { S3Client, CreateBucketCommand } from '@aws-sdk/client-s3';
export async function startTestStorage(port) {
  const win = process.platform === 'win32';
  const local = resolve('.local/visual-env', win ? 'Scripts/python.exe' : 'bin/python');
  const inVenv = !process.env.MOTO_SERVER && existsSync(local);
  const cmd = process.env.MOTO_SERVER || (inVenv ? local : 'moto_server');
  const ch = spawn(
    cmd,
    [...(inVenv ? ['-I', '-m', 'moto.server'] : []), '-H', '127.0.0.1', '-p', String(port)],
    { stdio: 'ignore', env: { ...process.env, MOTO_DISABLE_GLOBAL_CORS: 'true' } },
  );
  let problem;
  ch.on('error', (e) => {
    problem = e;
  });
  let ready = false;
  const endpoint = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; i < 90; i++) {
      if (problem || ch.exitCode !== null)
        throw Error('Install moto[server] per docs/setup.md or set MOTO_SERVER');
      try {
        if ((await fetch(endpoint, { signal: AbortSignal.timeout(300) })).ok) {
          ready = true;
          break;
        }
      } catch {}
      await delay(200);
    }
    if (!ready) throw Error('Private test storage did not start');
    const s3 = new S3Client({
      region: 'us-east-1',
      endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId: 'testing', secretAccessKey: 'testing' },
    });
    try {
      await s3.send(new CreateBucketCommand({ Bucket: 'stello-private' }));
    } finally {
      s3.destroy();
    }
    return async () => {
      if (ch.exitCode !== null || ch.signalCode) return;
      await new Promise((ok) => {
        ch.once('exit', ok);
        ch.kill();
      });
    };
  } catch (e) {
    ch.kill();
    throw e;
  }
}
