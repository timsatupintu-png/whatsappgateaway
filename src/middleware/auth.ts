import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { isConfiguredSecret } from '../config/env.js';

function timingSafeEquals(provided: string, expected: string): boolean {
  const providedDigest = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

/**
 * Middleware autentikasi wajib berbasis header `x-api-key`.
 * Fail-closed: mengembalikan 503 bila GATEWAY_API_KEY belum dikonfigurasi di server.
 */
export function createApiKeyAuthMiddleware(getExpectedKey: () => string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const expected = getExpectedKey();
    if (!isConfiguredSecret(expected)) {
      res.status(503).json({
        ok: false,
        error: 'GATEWAY_NOT_CONFIGURED',
        message: 'GATEWAY_API_KEY belum dikonfigurasi pada environment server.',
      });
      return;
    }

    const headerValue = req.header('x-api-key');
    if (!headerValue || !timingSafeEquals(headerValue.trim(), expected.trim())) {
      res.status(401).json({
        ok: false,
        error: 'UNAUTHORIZED',
        message: 'Header x-api-key tidak valid atau tidak disertakan.',
      });
      return;
    }

    next();
  };
}
