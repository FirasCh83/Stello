// Offline Google backchannel for tests ONLY. Ephemeral signing key, one-time codes, no real accounts.
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import type { Config } from '../../server/src/config.js';

export function googleFixture(c: Config) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const kid = randomUUID(),
    jwk = { ...publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' };
  const codes = new Map<
    string,
    { nonce: string; challenge: string; claims: Record<string, unknown>; badSignature: boolean }
  >();
  const redirect = c.APP_ORIGIN + '/api/auth/google/callback';
  let exchanges = 0;
  function authorize(url: URL, claims: Record<string, unknown> = {}, badSignature = false) {
    const p = url.searchParams;
    if (
      url.origin + url.pathname !== 'https://accounts.google.com/o/oauth2/v2/auth' ||
      p.get('redirect_uri') !== redirect ||
      p.get('client_id') !== c.GOOGLE_CLIENT_ID ||
      p.get('scope') !== 'openid email' ||
      p.get('response_type') !== 'code' ||
      p.get('code_challenge_method') !== 'S256' ||
      !p.get('code_challenge') ||
      !p.get('nonce') ||
      !p.get('state')
    )
      throw Error('Unexpected test authorization request');
    const code = randomUUID();
    codes.set(code, {
      nonce: p.get('nonce')!,
      challenge: p.get('code_challenge')!,
      claims,
      badSignature,
    });
    const callback = new URL(redirect);
    callback.search = new URLSearchParams({ code, state: p.get('state')! }).toString();
    return callback;
  }
  const transport: typeof fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [jwk] });
    if (url !== 'https://oauth2.googleapis.com/token') throw Error('Unexpected test network request');
    exchanges++;
    const p = new URLSearchParams(String(init?.body)),
      code = p.get('code') ?? '',
      record = codes.get(code);
    codes.delete(code);
    if (
      !record ||
      init?.method !== 'POST' ||
      p.get('grant_type') !== 'authorization_code' ||
      p.get('redirect_uri') !== redirect ||
      p.get('client_id') !== c.GOOGLE_CLIENT_ID ||
      p.get('client_secret') !== c.GOOGLE_CLIENT_SECRET ||
      createHash('sha256')
        .update(p.get('code_verifier') ?? '')
        .digest('base64url') !== record.challenge
    )
      return Response.json({ error: 'invalid_grant' }, { status: 400 });
    const now = Math.floor(Date.now() / 1000);
    const payload = {
      iss: 'https://accounts.google.com',
      aud: c.GOOGLE_CLIENT_ID,
      sub: 'test-subject',
      email: 'test-studio@example.test',
      hd: 'example.test',
      email_verified: true,
      iat: now,
      exp: now + 300,
      nonce: record.nonce,
      ...record.claims,
    };
    const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const data = `${b64({ alg: 'RS256', kid })}.${b64(payload)}`;
    const sig = record.badSignature
      ? randomBytes(256)
      : sign('RSA-SHA256', Buffer.from(data), privateKey);
    return Response.json({
      token_type: 'Bearer',
      access_token: randomUUID(),
      id_token: `${data}.${sig.toString('base64url')}`,
    });
  };
  return { authorize, transport, exchanges: () => exchanges };
}
