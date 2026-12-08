import {
  S3Client,
  HeadBucketCommand,
  CreateBucketCommand,
  PutObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';
// Local Compose bootstrap only. Never change a remote production bucket's policies.
if (process.env.NODE_ENV === 'production' || process.env.S3_ENDPOINT !== 'http://storage:9000')
  throw Error('Local Compose storage bootstrap only');
const Bucket = process.env.S3_BUCKET;
const s = new S3Client({
  maxAttempts: 10,
  endpoint: process.env.S3_ENDPOINT,
  region: process.env.S3_REGION || 'us-east-1',
  forcePathStyle: true,
  credentials: { accessKeyId: process.env.S3_ACCESS_KEY, secretAccessKey: process.env.S3_SECRET_KEY },
});
try {
  try {
    await s.send(new HeadBucketCommand({ Bucket }));
  } catch (e) {
    if (e.$metadata?.httpStatusCode !== 404) throw e;
    await s.send(new CreateBucketCommand({ Bucket }));
  }
  const Key = 'probe/' + randomUUID();
  await s.send(new PutObjectCommand({ Bucket, Key, Body: 'privacy check' }));
  try {
    const r = await fetch(`${process.env.S3_ENDPOINT}/${Bucket}/${Key}`, { redirect: 'error' });
    if (![401, 403].includes(r.status))
      throw Error('Bucket does not deny anonymous reads; refusing startup');
  } finally {
    await s.send(new DeleteObjectCommand({ Bucket, Key }));
  }
  console.log('Private bucket ready');
} finally {
  s.destroy();
}
