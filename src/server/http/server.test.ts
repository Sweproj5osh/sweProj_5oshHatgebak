import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHostEdgeServer, createHttpsServer, readAllowedBrowserOrigins, tlsEndsAtHostEdge } from './server';
import { findBuiltWebBundle } from './static-web';
import { httpsFetch } from '../test-support/https-fetch';
import { testApplication, tokenFor } from '../test-support/test-helpers';
import { throwawayCertificate } from '../test-support/throwaway-certificate';

const certificate = throwawayCertificate();
const fetch = (url: string, init: Parameters<typeof httpsFetch>[1] = {}) => httpsFetch(url, init, certificate.cert);

describe('http server adapter', () => {
  const server = createHttpsServer(testApplication().handle, certificate);
  let baseUrl = '';

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, resolve));
    baseUrl = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('parses a JSON write, runs the pipeline and answers JSON', async () => {
    const response = await fetch(`${baseUrl}/example/tickets`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${tokenFor('driver')}`,
        'x-request-id': 'request-0001',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ siteId: 'site-1', entryCode: 'ENTRY-1' }),
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ operation: 'example.driver.openTicket', requestId: 'request-0001' });
  });

  it('passes the query string to reads', async () => {
    const response = await fetch(`${baseUrl}/audit-log?districtId=district-1`, {
      headers: { authorization: `Bearer ${tokenFor('member')}` },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ entries: [] });
  });

  it('writes a text export under its own media type instead of JSON', async () => {
    const response = await fetch(`${baseUrl}/audit-log/export.csv`, { headers: { authorization: `Bearer ${tokenFor('chair')}` } });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(await response.text()).toMatch(/^id,recordedAt,operation/);
  });

  it('answers 404 with the path alone deciding the route', async () => {
    const response = await fetch(`${baseUrl}/nowhere?x=1`, { headers: { authorization: `Bearer ${tokenFor('chair')}` } });
    expect(response.status).toBe(404);
  });
});

describe('http server adapter behind a host edge that ends HTTPS (ADR-31)', () => {
  const server = createHostEdgeServer(async (request) => ({ status: 200, body: { address: request.address, path: request.path } }));
  let baseUrl = '';
  const throughTheEdge = { 'x-forwarded-proto': 'https', 'x-real-ip': '203.0.113.7' };

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('hands a forwarded request to the pipeline with the edge-reported client address', async () => {
    const response = await globalThis.fetch(`${baseUrl}/audit-log`, { headers: throughTheEdge });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ address: '203.0.113.7', path: '/audit-log' });
  });

  it('refuses a request that did not come through the edge over HTTPS', async () => {
    const plain = await globalThis.fetch(`${baseUrl}/audit-log`, { headers: { 'x-forwarded-proto': 'http', 'x-real-ip': '203.0.113.7' } });
    const direct = await globalThis.fetch(`${baseUrl}/audit-log`);
    expect(plain.status).toBe(403);
    expect(direct.status).toBe(403);
  });

  it('is chosen only by TLS_ENDS_AT_HOST_EDGE=true', () => {
    expect(tlsEndsAtHostEdge({ TLS_ENDS_AT_HOST_EDGE: 'true' })).toBe(true);
    expect(tlsEndsAtHostEdge({ TLS_ENDS_AT_HOST_EDGE: 'yes' })).toBe(false);
    expect(tlsEndsAtHostEdge({})).toBe(false);
  });
});

describe('http server adapter for browsers on this computer, in prototype mode only (ADR-34)', () => {
  const answering = createHttpsServer(testApplication().handle, certificate, { localBrowsers: true });
  const plain = createHttpsServer(testApplication().handle, certificate);
  let answeringUrl = '';
  let plainUrl = '';
  const ask = (url: string, origin: string) =>
    fetch(`${url}/example/tickets`, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type,x-request-id' } });

  beforeAll(async () => {
    await new Promise<void>((resolve) => answering.listen(0, resolve));
    await new Promise<void>((resolve) => plain.listen(0, resolve));
    answeringUrl = `https://127.0.0.1:${(answering.address() as AddressInfo).port}`;
    plainUrl = `https://127.0.0.1:${(plain.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => answering.close(() => resolve()));
    await new Promise<void>((resolve) => plain.close(() => resolve()));
  });

  it('answers the browser\'s question from a page on localhost, and names that page on the real answer', async () => {
    const question = await ask(answeringUrl, 'http://localhost:8083');
    expect(question.status).toBe(204);
    expect(question.headers.get('access-control-allow-origin')).toBe('http://localhost:8083');
    expect(question.headers.get('access-control-allow-headers')).toBe('authorization, content-type, x-request-id');

    const answer = await fetch(`${answeringUrl}/example/tickets`, {
      method: 'POST',
      headers: { origin: 'http://localhost:8083', authorization: `Bearer ${tokenFor('driver')}`, 'x-request-id': 'request-0101', 'content-type': 'application/json' },
      body: JSON.stringify({ siteId: 'site-1', entryCode: 'ENTRY-1' }),
    });
    expect(answer.status).toBe(201);
    expect(answer.headers.get('access-control-allow-origin')).toBe('http://localhost:8083');
  });

  it('names no other origin, and still checks the token', async () => {
    const foreign = await ask(answeringUrl, 'https://example.com');
    expect(foreign.status).toBe(400);
    expect(foreign.headers.get('access-control-allow-origin')).toBeUndefined();
    const unsigned = await fetch(`${answeringUrl}/audit-log`, { headers: { origin: 'http://localhost:8083' } });
    expect(unsigned.status).toBe(401);
  });

  it('answers no browser question at all without prototype mode', async () => {
    const question = await ask(plainUrl, 'http://localhost:8083');
    expect(question.status).toBe(400);
    expect(question.headers.get('access-control-allow-origin')).toBeUndefined();
  });
});

describe('http server adapter serving the same-origin committee web bundle (ADR-35)', () => {
  let temporaryRoot = '';
  let bundleDirectory = '';
  let httpsServer: ReturnType<typeof createHttpsServer>;
  let edgeServer: ReturnType<typeof createHostEdgeServer>;
  let httpsBaseUrl = '';
  let edgeBaseUrl = '';
  const throughTheEdge = { 'x-forwarded-proto': 'https', 'x-real-ip': '203.0.113.7' };

  beforeAll(async () => {
    temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'sayes-web-bundle-'));
    bundleDirectory = path.join(temporaryRoot, 'web');
    const outsideSecret = path.join(temporaryRoot, 'secret.txt');
    await writeFile(outsideSecret, 'not-public');
    await mkdir(path.join(bundleDirectory, '_expo', 'static', 'js', 'web'), { recursive: true });
    await mkdir(path.join(bundleDirectory, 'assets'), { recursive: true });
    await writeFile(path.join(bundleDirectory, 'index.html'), '<!doctype html><div id="root"></div>');
    await writeFile(path.join(bundleDirectory, 'metadata.json'), '{"version":0}');
    await writeFile(path.join(bundleDirectory, '_expo', 'static', 'js', 'web', 'app.js'), 'console.log("ok");');
    await writeFile(path.join(bundleDirectory, 'assets', 'font.ttf'), 'font-bytes');
    await symlink(outsideSecret, path.join(bundleDirectory, 'assets', 'escape.ttf'));

    const application = testApplication();
    httpsServer = createHttpsServer(application.handle, certificate, { webBundleDirectory: bundleDirectory });
    edgeServer = createHostEdgeServer(application.handle, { webBundleDirectory: bundleDirectory });
    await new Promise<void>((resolve) => httpsServer.listen(0, resolve));
    await new Promise<void>((resolve) => edgeServer.listen(0, resolve));
    httpsBaseUrl = `https://127.0.0.1:${(httpsServer.address() as AddressInfo).port}`;
    edgeBaseUrl = `http://127.0.0.1:${(edgeServer.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => httpsServer.close(() => resolve()));
    await new Promise<void>((resolve) => edgeServer.close(() => resolve()));
    await rm(temporaryRoot, { recursive: true, force: true });
  });

  it('finds a built bundle only when index.html is present', async () => {
    expect(await findBuiltWebBundle(bundleDirectory)).toBeTruthy();
    expect(await findBuiltWebBundle(path.join(temporaryRoot, 'missing'))).toBeUndefined();
  });

  it('serves index.html and static bundle assets over HTTPS while keeping unknown paths token-checked', async () => {
    const root = await fetch(`${httpsBaseUrl}/`);
    expect(root.status).toBe(200);
    expect(root.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(root.headers.get('cache-control')).toBe('no-cache');
    expect(await root.text()).toContain('<div id="root"></div>');

    const headRoot = await fetch(`${httpsBaseUrl}/`, { method: 'HEAD' });
    expect(headRoot.status).toBe(200);
    expect(headRoot.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await headRoot.text()).toBe('');

    const script = await fetch(`${httpsBaseUrl}/_expo/static/js/web/app.js`);
    expect(script.status).toBe(200);
    expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(script.headers.get('cache-control')).toContain('immutable');
    expect(await script.text()).toBe('console.log("ok");');

    const font = await fetch(`${httpsBaseUrl}/assets/font.ttf`);
    expect(font.status).toBe(200);
    expect(font.headers.get('content-type')).toBe('font/ttf');

    const metadata = await fetch(`${httpsBaseUrl}/metadata.json`);
    expect(metadata.status).toBe(401);

    const unknown = await fetch(`${httpsBaseUrl}/unknown-page`);
    expect(unknown.status).toBe(401);

    const postRoot = await fetch(`${httpsBaseUrl}/`, { method: 'POST' });
    expect(postRoot.status).toBe(401);
  });

  it('refuses path traversal and symlink escapes out of the web bundle directory', async () => {
    const encodedTraversal = await fetch(`${httpsBaseUrl}/_expo/%2e%2e/%2e%2e/secret.txt`);
    expect(encodedTraversal.status).toBe(401);

    const symlinkEscape = await fetch(`${httpsBaseUrl}/assets/escape.ttf`);
    expect(symlinkEscape.status).toBe(401);
  });

  it('serves the web bundle behind the host edge only for forwarded HTTPS requests', async () => {
    const direct = await globalThis.fetch(`${edgeBaseUrl}/`);
    expect(direct.status).toBe(403);

    const forwarded = await globalThis.fetch(`${edgeBaseUrl}/`, { headers: throughTheEdge });
    expect(forwarded.status).toBe(200);
    expect(forwarded.headers.get('content-type')).toBe('text/html; charset=utf-8');

    const forwardedApi = await globalThis.fetch(`${edgeBaseUrl}/audit-log`, { headers: throughTheEdge });
    expect(forwardedApi.status).toBe(401);
  });

  it('answers Cross-Origin Resource Sharing preflight requests behind the host edge for local and HTTPS origins', async () => {
    const localPreflight = await globalThis.fetch(`${edgeBaseUrl}/sign-in-codes`, {
      method: 'OPTIONS',
      headers: {
        ...throughTheEdge,
        origin: 'http://localhost:8081',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,x-request-id',
      },
    });
    expect(localPreflight.status).toBe(204);
    expect(localPreflight.headers.get('access-control-allow-origin')).toBe('http://localhost:8081');
    expect(localPreflight.headers.get('access-control-allow-headers')).toBe('authorization, content-type, x-request-id');

    const httpsPreflight = await globalThis.fetch(`${edgeBaseUrl}/sign-in-codes`, {
      method: 'OPTIONS',
      headers: { ...throughTheEdge, origin: 'https://dashboard.example.com' },
    });
    expect(httpsPreflight.status).toBe(204);
    expect(httpsPreflight.headers.get('access-control-allow-origin')).toBe('https://dashboard.example.com');

    const plainHttpForeign = await globalThis.fetch(`${edgeBaseUrl}/sign-in-codes`, {
      method: 'OPTIONS',
      headers: { ...throughTheEdge, origin: 'http://example.com' },
    });
    expect(plainHttpForeign.status).toBe(400);
    expect(plainHttpForeign.headers.get('access-control-allow-origin')).toBeNull();

    const directPreflight = await globalThis.fetch(`${edgeBaseUrl}/sign-in-codes`, {
      method: 'OPTIONS',
      headers: { origin: 'http://localhost:8081' },
    });
    expect(directPreflight.status).toBe(403);
  });

  it('restricts host-edge Cross-Origin Resource Sharing origins when ALLOWED_BROWSER_ORIGINS is configured', async () => {
    const allowed = readAllowedBrowserOrigins({ ALLOWED_BROWSER_ORIGINS: ' https://allowed.example.com , http://localhost:8081 ' });
    expect(allowed).toEqual(['https://allowed.example.com', 'http://localhost:8081']);
    expect(readAllowedBrowserOrigins({})).toBeUndefined();

    const restricted = createHostEdgeServer(testApplication().handle, { allowedBrowserOrigins: allowed ?? [] });
    await new Promise<void>((resolve) => restricted.listen(0, resolve));
    const restrictedUrl = `http://127.0.0.1:${(restricted.address() as AddressInfo).port}`;
    try {
      const permitted = await globalThis.fetch(`${restrictedUrl}/sign-in-codes`, {
        method: 'OPTIONS',
        headers: { ...throughTheEdge, origin: 'https://allowed.example.com' },
      });
      expect(permitted.status).toBe(204);
      expect(permitted.headers.get('access-control-allow-origin')).toBe('https://allowed.example.com');

      const blocked = await globalThis.fetch(`${restrictedUrl}/sign-in-codes`, {
        method: 'OPTIONS',
        headers: { ...throughTheEdge, origin: 'https://other.example.com' },
      });
      expect(blocked.status).toBe(400);
      expect(blocked.headers.get('access-control-allow-origin')).toBeNull();
    } finally {
      await new Promise<void>((resolve) => restricted.close(() => resolve()));
    }
  });
});
