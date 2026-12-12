import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, Response } from 'express';
import { createApiKeyAuthMiddleware } from './auth';

function createMockReq(apiKey?: string): Request {
  return {
    header(name: string) {
      return name.toLowerCase() === 'x-api-key' ? apiKey : undefined;
    },
  } as unknown as Request;
}

function createMockRes() {
  let statusCode = 200;
  let body: unknown = null;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  } as unknown as Response;

  return { res, getStatus: () => statusCode, getBody: () => body };
}

test('auth middleware fails closed with 503 when GATEWAY_API_KEY is unconfigured', () => {
  const middleware = createApiKeyAuthMiddleware(() => '');
  const mock = createMockRes();
  let calledNext = false;

  middleware(createMockReq('any-key'), mock.res, () => {
    calledNext = true;
  });

  assert.equal(calledNext, false);
  assert.equal(mock.getStatus(), 503);
});

test('auth middleware returns 401 when x-api-key is missing or incorrect', () => {
  const middleware = createApiKeyAuthMiddleware(() => 'super-secret-gateway-key');

  const missing = createMockRes();
  middleware(createMockReq(undefined), missing.res, () => {
    assert.fail('Should not call next when header is missing');
  });
  assert.equal(missing.getStatus(), 401);

  const wrong = createMockRes();
  middleware(createMockReq('wrong-key'), wrong.res, () => {
    assert.fail('Should not call next when header does not match');
  });
  assert.equal(wrong.getStatus(), 401);
});

test('auth middleware allows request with exact matching x-api-key', () => {
  const middleware = createApiKeyAuthMiddleware(() => 'super-secret-gateway-key');
  const ok = createMockRes();
  let calledNext = false;

  middleware(createMockReq('super-secret-gateway-key'), ok.res, () => {
    calledNext = true;
  });

  assert.equal(calledNext, true);
});
