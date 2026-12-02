import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHostEdgeServer, createHttpsServer, tlsEndsAtHostEdge } from './server';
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
