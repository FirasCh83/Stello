import { Router } from 'express';
import { Prisma } from '@prisma/client';
import * as oidc from 'openid-client';
import { z } from 'zod';
import { onboardingState } from '../subscription-state.js';
import type { Config } from '../config.js';
import { createSession, sessionKey, type Context } from '../context.js';
import { email, hash, HttpError, seal, token, unseal } from '../lib.js';

const callbackPath = '/api/auth/google/callback';
const lifetime = 10 * 60_000;
const opaque = /^[a-zA-Z0-9_-]{43}$/;
const claims = z.object({
  sub: z.string().min(1).max(255),
  email,
  email_verified: z.literal(true),
  hd: z.string().min(1).optional(),
  azp: z.string().optional(),
});

function googleClient(c: Config) {
  if (!c.GOOGLE_CLIENT_ID || !c.GOOGLE_CLIENT_SECRET) return null;
  // Fixed Google discovery metadata; neither the browser nor a token chooses the issuer or keys URL.
  const client = new oidc.Configuration(
    {
      issuer: 'https://accounts.google.com',
      authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
      token_endpoint: 'https://oauth2.googleapis.com/token',
      jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
      id_token_signing_alg_values_supported: ['RS256'],
    },
    c.GOOGLE_CLIENT_ID,
    { client_secret: c.GOOGLE_CLIENT_SECRET, id_token_signed_response_alg: 'RS256' },
  );
  // For a code exchange, TLS alone is the library default. Also verify the ID token's signature.
  oidc.enableNonRepudiationChecks(client);
  client.timeout = 10;
  return client;
}

async function creatorForGoogle(x: Context, googleSubject: string, address: string) {
  const select = {
    id: true,
    email: true,
    role: true,
    status: true,
    verifiedAt: true,
    profile: { select: { subscription: true } },
  } as const;
  const existing = () => x.db.user.findUnique({ where: { googleSubject }, select });
  const known = await existing();
  if (known) return known;
  try {
    return await x.db.user.create({
      data: { googleSubject, email: address, verifiedAt: new Date(), role: 'CREATOR' },
      select,
    });
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
    // Concurrent first login of the SAME subject may win. A duplicate email is never a link.
    return existing();
  }
}

export function googleAuth(x: Context) {
  const r = Router(),
    client = googleClient(x.c);
  const redirect = x.c.APP_ORIGIN + callbackPath;
  const cookie = sessionKey(x.c) + '-google';
  const options = {
    httpOnly: true,
    secure: x.c.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  } as const;
  r.get('/providers', (_q, s) => s.json({ google: !!client }));
  r.post('/google/start', async (_q, s) => {
    if (!client) throw new HttpError(503, 'Google sign-in is not configured');
    const browser = token(),
      state = token(),
      nonce = oidc.randomNonce(),
      verifier = oidc.randomPKCECodeVerifier();
    const url = oidc.buildAuthorizationUrl(client, {
      scope: 'openid email',
      redirect_uri: redirect,
      state,
      nonce,
      prompt: 'select_account',
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
    });
    await x.db.$transaction([
      x.db.googleLoginAttempt.deleteMany({ where: { expiresAt: { lte: new Date() } } }),
      x.db.googleLoginAttempt.create({
        data: {
          hash: hash(browser + ':' + state),
          sealed: seal(x.c.APP_KEY, { nonce, verifier }),
          expiresAt: new Date(Date.now() + lifetime),
        },
      }),
    ]);
    s.cookie(cookie, browser, { ...options, maxAge: lifetime }).json({ url: url.href });
  });
  r.get('/google/callback', async (q, s) => {
    const back = (reason: 'retry' | 'cancelled' | 'existing' | 'email' | 'unavailable') =>
      s.redirect(303, '/login?google=' + reason);
    if (!client) return back('unavailable');
    // Only query parameters come from the request. Never trust Host or a return-to URL.
    const url = new URL(redirect);
    url.search = new URL(q.originalUrl, x.c.APP_ORIGIN).search;
    const [state, duplicate] = url.searchParams.getAll('state'),
      browser = q.cookies[cookie];
    if (
      duplicate !== undefined ||
      !state ||
      !opaque.test(state) ||
      typeof browser !== 'string' ||
      !opaque.test(browser)
    )
      return back('retry');
    // Consume exactly once, even for parallel callbacks or a subsequently rejected exchange.
    const attempt = await x.db.googleLoginAttempt
      .delete({
        where: { hash: hash(browser + ':' + state), expiresAt: { gt: new Date() } },
      })
      .catch((err: unknown) => {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') return null;
        throw err;
      });
    if (!attempt) return back('retry');
    s.clearCookie(cookie, options);
    if (url.searchParams.has('error'))
      return back(url.searchParams.get('error') === 'access_denied' ? 'cancelled' : 'retry');
    const { nonce, verifier } = unseal<{ nonce: string; verifier: string }>(
      x.c.APP_KEY,
      attempt.sealed,
    );
    let identity: z.infer<typeof claims>;
    try {
      const result = await oidc.authorizationCodeGrant(client, url, {
        expectedState: state,
        expectedNonce: nonce,
        pkceCodeVerifier: verifier,
        idTokenExpected: true,
      });
      identity = claims.parse(result.claims());
    } catch {
      // Do not expose codes, tokens or provider responses in redirects, logs or user messages.
      return back('retry');
    }
    if (identity.azp !== undefined && identity.azp !== x.c.GOOGLE_CLIENT_ID) return back('retry');
    // Google may have verified a third-party consumer mailbox long ago without owning it today.
    if (!identity.email.endsWith('@gmail.com') && !identity.hd) return back('email');
    const user = await creatorForGoogle(x, identity.sub, identity.email);
    if (!user) return back('existing');
    if (user.status !== 'ACTIVE' || user.email !== identity.email) return back('unavailable');
    await createSession(x, user.id, s);
    s.redirect(
      303,
      user.role === 'ADMIN'
        ? '/admin'
        : user.role !== 'CREATOR' || onboardingState(user) === 'COMPLETED'
          ? '/studio'
          : '/onboarding',
    );
  });
  return r;
}
