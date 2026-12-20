import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT, exportJWK } from 'jose';
import { identity } from '../src/lib/server/auth';
test('Access accepts a signed application assertion for this team and audience only', async (t) => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const issuedAt = Math.floor(Date.now() / 1000);
  const issuer = 'https://unit-test.cloudflareaccess.com';
  const jwk = await exportJWK(publicKey);
  t.mock.method(globalThis, 'fetch', async (url: string | URL) => {
    assert.equal(String(url), issuer + '/cdn-cgi/access/certs');
    return Response.json({ keys: [{ ...jwk, kid: 'test' }] });
  });
  const issue = (aud = 'leaf', expiry = '10m', type = 'app') =>
    new SignJWT({ email: 'MEMBER@example.test', type })
      .setIssuer(issuer)
      .setAudience(aud)
      .setSubject('member')
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setIssuedAt(issuedAt)
      .setExpirationTime(expiry)
      .sign(privateKey);
  const verify = (token: string) => identity(token, 'unit-test', 'leaf');
  assert.deepEqual(await verify(await issue()), {
    email: 'member@example.test',
    subject: issuer + '/member',
    issuedAt
  });
  await assert.rejects(verify(await issue('other')));
  await assert.rejects(verify(await issue('leaf', '-5m')));
  await assert.rejects(verify(await issue('leaf', '5m', 'org')));
  await assert.rejects(verify('invalid'));
});
