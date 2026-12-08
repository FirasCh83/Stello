import { PrismaClient } from '@prisma/client';
import { parseConfig } from './config.js';
import { makeApp, log } from './app.js';
import { privateBucket } from './providers/storage.js';
import { verifyPrivateStorage } from './providers/storage-privacy.js';
import { maintainSubscriptions } from './modules/subscription-checkout.js';
import { ipay } from './providers/ipay.js';
import { reconcilePayments } from './modules/reconcile.js';
import { flushMail, mailTransport } from './providers/email.js';
const c = parseConfig(process.env),
  db = new PrismaClient(),
  send = mailTransport(c);
const x = { c, db, storage: privateBucket(c), pay: ipay };
if (c.NODE_ENV === 'production') await verifyPrivateStorage(c, x.storage);
const app = makeApp(x);
const server = app.listen(c.PORT, () =>
  log.info({ port: c.PORT, payments: 'disabled' }, 'STELLO API ready'),
);
let busy = false;
const timer = setInterval(async () => {
  if (busy) return;
  busy = true;
  try {
    await flushMail(db, c, send);
  } catch {
    log.error('Mail worker unavailable');
  } finally {
    busy = false;
  }
}, 4000);
let maintaining = false;
const membershipTimer = setInterval(async () => {
  if (maintaining) return;
  maintaining = true;
  try {
    await maintainSubscriptions(x);
  } catch {
    log.error('Membership maintenance unavailable');
  } finally {
    maintaining = false;
  }
}, 60000);
membershipTimer.unref();
const activeTimers = [timer, membershipTimer];
if (ipay.enabled) {
  let verifying = false;
  const check = setInterval(async () => {
    if (verifying) return;
    verifying = true;
    try {
      const r = await reconcilePayments(x);
      if (r.unavailable) log.warn(r, 'Payment reconciliation needs retry');
    } catch {
      log.error('Payment reconciliation unavailable');
    } finally {
      verifying = false;
    }
  }, 60000);
  check.unref();
  activeTimers.push(check);
}
timer.unref();
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    activeTimers.forEach((t) => clearInterval(t));
    server.close(async () => {
      await db.$disconnect();
      process.exit(0);
    });
  });
