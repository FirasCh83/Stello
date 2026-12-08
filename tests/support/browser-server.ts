import express from 'express';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { parseConfig } from '../../server/src/config.js';
import { makeApp } from '../../server/src/app.js';
import { privateBucket } from '../../server/src/providers/storage.js';
import { flushMail, mailTransport } from '../../server/src/providers/email.js';
import { testGateway } from './gateway.js';
import { googleFixture } from './google.js';
if (process.env.NODE_ENV !== 'test' || !process.env.STELLO_DB_TEST) throw Error('Test harness only');
const c = parseConfig(process.env),
  db = new PrismaClient(),
  port = Number(process.env.TEST_GATEWAY_PORT),
  origin = 'http://127.0.0.1:' + port,
  g = testGateway(origin);
const google = googleFixture(c),
  originalFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const { hostname } = new URL(input instanceof Request ? input.url : String(input));
  return hostname.endsWith('.googleapis.com')
    ? google.transport(input, init)
    : originalFetch(input, init);
};
const app = makeApp({ c, db, storage: privateBucket(c), pay: g.pay });
app.listen(c.PORT, '127.0.0.1');
const finish = express();
finish.get('/oidc/authorize', (q, s) => {
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.search = new URL(q.originalUrl, origin).search;
  s.redirect(
    303,
    google.authorize(auth, { sub: 'browser-fixture', email: 'google-browser@example.test' }).href,
  );
});
finish.get('/checkout/:ref', (q, s) => {
  const rec = g.records.get(q.params.ref);
  if (!rec) {
    s.sendStatus(404);
    return;
  }
  s.type('html').send(
    `<!doctype html><title>Contract test only</title><h1>Local test checkout</h1><a href="${rec.a.returnUrl}">Return to receipt without payment</a><form method="post"><button name="result" value="captured">Simulate confirmed payment</button><button name="result" value="failed">Simulate failed payment</button></form>`,
  );
});
finish.post('/checkout/:ref', express.urlencoded({ extended: false }), async (q, s) => {
  const ref = String(q.params.ref),
    rec = g.records.get(ref);
  if (!rec || !['captured', 'failed'].includes(q.body.result)) {
    s.sendStatus(400);
    return;
  }
  rec.e.state = q.body.result;
  const body = JSON.stringify({ eventId: randomUUID(), reference: ref });
  const res = await fetch(process.env.API_PROXY + '/api/webhooks/ipay', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-contract-test-signature': g.sign(body) },
    body,
  });
  if (!res.ok) {
    s.sendStatus(502);
    return;
  }
  s.redirect(303, rec.a.returnUrl);
});
finish.listen(port, '127.0.0.1');
const sender = mailTransport(c);
let working = false;
setInterval(async () => {
  if (working) return;
  working = true;
  try {
    await flushMail(db, c, sender);
  } finally {
    working = false;
  }
}, 350).unref();
