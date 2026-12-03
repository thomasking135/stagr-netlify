import { createHash, timingSafeEqual } from 'node:crypto';
import app from '../../dist/server/index.js';

const hash = value => createHash('sha256').update(value).digest();

export default async function handler(request) {
  const password = process.env.STAGR_SITE_PASSWORD;
  if (!password) {
    return new Response('StagR access setup is pending.', { status: 503 });
  }

  const expected = 'Basic ' + Buffer.from('stagr:' + password).toString('base64');
  const actual = request.headers.get('authorization') || '';
  if (!timingSafeEqual(hash(actual), hash(expected))) {
    return new Response('Sign in to StagR.', {
      status: 401,
      headers: { 'WWW-Authenticate': 'Basic realm="StagR"' }
    });
  }

  const response = await app.fetch(request, process.env);
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'private, no-store');
  return new Response(response.body, { status: response.status, headers });
}

export const config = { path: ["/", "/sample.jpg", "/api/status", "/api/stage"] };
