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
        `SELECT u.id,u.email,u.name,u.admin,u.colors,u.subject,
         f.id picture_id,f.mime picture_mime,f.bytes picture_bytes
         FROM users u LEFT JOIN files f ON f.id=u.picture AND f.owner=u.id AND f.item IS NULL AND f.state='ready'
         WHERE u.email=? AND u.active=1 AND u.allowed=1 AND u.revoked_at<?`
      )
      .bind(email, issuedAt)
      .first<{
        id: string;
        email: string;
        name: string;
        admin: number;
        colors: string | null;
        subject: string | null;
        picture_id: string | null;
        picture_mime: string | null;
        picture_bytes: number | null;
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
    colors: { ...defaultColors, ...(row.colors ? JSON.parse(row.colors) : {}) },
    picture: row.picture_id
      ? { id: row.picture_id, mime: row.picture_mime!, bytes: row.picture_bytes! }
      : null
  };
}

/** D1 may wrap the SQLite diagnostic in an error cause. */
export function missingActivityColumn(error: unknown): boolean {
  for (let current = error, depth = 0; current instanceof Error && depth < 5; current = current.cause, depth++) {
    if (/\bno such column: (?:u\.)?last_activity\b/i.test(current.message)) return true;
  }
  return false;
}

/** At most one persisted activity update per account in each five-minute interval. */
export async function recordActivity(db: D1Database, user: Member, subject: string, issuedAt: number) {
  try {
    const result = await db.prepare(
      `UPDATE users SET last_activity=unixepoch()
       WHERE id=? AND subject=? AND active=1 AND allowed=1 AND revoked_at<?
         AND (last_activity IS NULL OR last_activity<=unixepoch()-300)`
    ).bind(user.id, subject, issuedAt).run();
    return result.meta.changes > 0;
  } catch (error) {
    if (missingActivityColumn(error)) return false;
    throw error;
  }
}
