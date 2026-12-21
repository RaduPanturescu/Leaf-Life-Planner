import { error } from '@sveltejs/kit';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { defaultColors, type Member } from '../model';
import { z } from 'zod';
export const address = z
  .email()
  .max(254)
  .refine((e) => !e.includes('*'))
  .transform((e) => e.toLowerCase());
const keys = new Map<string, JWTVerifyGetKey>();
/** Only Cloudflare's public keys are fetched. Never derive the issuer or keys URL from request data. */
export async function identity(token: string | null, team: string, audience: string) {
  if (!token || !team || !/^[a-z0-9-]+$/.test(team) || !audience)
    error(403, 'Cloudflare Access is required.');
  const issuer = `https://${team}.cloudflareaccess.com`;
  if (!keys.has(issuer)) keys.set(issuer, createRemoteJWKSet(new URL(issuer + '/cdn-cgi/access/certs')));
  try {
    const { payload } = await jwtVerify(token, keys.get(issuer)!, {
      algorithms: ['RS256'],
      issuer,
      audience,
      requiredClaims: ['sub', 'email', 'exp', 'iat']
    });
    if (!payload.sub || payload.type !== 'app' || !payload.iat || payload.iat > Date.now() / 1000 + 5)
      throw new Error();
    return {
      email: address.parse(payload.email),
      subject: issuer + '/' + payload.sub,
      issuedAt: payload.iat
    };
  } catch {
    error(403, 'Sign in with an approved Google account.');
  }
}
/** Enrollment is atomic. Never reassign an enrolled email to a different Access subject. */
export async function authenticate(
  db: D1Database,
  email: string,
  subject: string,
  issuedAt: number
): Promise<Member> {
  const lookup = () =>
    db
      .prepare(
        'SELECT id,email,name,admin,colors,subject FROM users WHERE email=? AND active=1 AND allowed=1 AND revoked_at<?'
      )
      .bind(email, issuedAt)
      .first<{
        id: string;
        email: string;
        name: string;
        admin: number;
        colors: string | null;
        subject: string | null;
      }>();
  let row = await lookup();
  if (row && row.subject === null) {
    await db
      .prepare(
        'UPDATE users SET subject=? WHERE id=? AND subject IS NULL AND active=1 AND allowed=1 AND revoked_at<? AND (admin=1 OR (SELECT registration FROM settings WHERE id=1)=1)'
      )
      .bind(subject, row.id, issuedAt)
      .run();
    row = await lookup();
  }
  if (!row || row.subject !== subject)
    error(403, 'This account cannot open Leaf. Contact the administrator.');
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    admin: !!row.admin,
    colors: { ...defaultColors, ...(row.colors ? JSON.parse(row.colors) : {}) }
  };
}
