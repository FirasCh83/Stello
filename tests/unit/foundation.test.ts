import { describe, expect, it } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import { money, ticket, readTicket, seal, unseal, username } from '../../server/src/lib.js';
import { inspectFile } from '../../server/src/providers/file-policy.js';
import { ipay } from '../../server/src/providers/ipay.js';
const key = randomBytes(32).toString('hex');
describe('foundation invariants', () => {
  it('formats exact millimes including large aggregates', () => {
    expect(money(35005)).toBe('35.005 TND');
    expect(money(9007199254740993n)).toBe('9007199254740.993 TND');
  });
  it('verifies download tickets and rejects expiry or a changed signature', () => {
    const e = randomUUID(),
      now = Date.now(),
      t = ticket(key, e, now + 30000);
    expect(readTicket(key, t, now)).toBe(e);
    expect(() => readTicket(key, t, now + 30000)).toThrow();
    expect(() => readTicket(key, t + 'x', now)).toThrow();
  });
  it('encrypts email capabilities at rest', () => {
    const sealed = seal(key, 'private');
    expect(sealed).not.toContain('private');
    expect(unseal(key, sealed)).toBe('private');
    expect(() => unseal('0'.repeat(64), sealed)).toThrow();
  });
  it('rejects reserved handles and disguised binary uploads', () => {
    expect(username.safeParse('admin').success).toBe(false);
    expect(() => inspectFile('book.pdf', Buffer.from('<html>'))).toThrow();
    expect(inspectFile('book.txt', Buffer.from('Lesson notes')).mime).toBe('text/plain');
  });
  it('cannot activate undocumented iPay calls', async () => {
    expect(ipay.enabled).toBe(false);
    await expect(ipay.getTransactionStatus('abc')).rejects.toThrow('not enabled');
  });
});
