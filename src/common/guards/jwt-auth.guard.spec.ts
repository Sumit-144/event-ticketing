/* eslint-disable @typescript-eslint/no-empty-function */
import {
  ExecutionContext,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Public } from '../decorators/public.decorator';
import { JwtAuthGuard } from './jwt-auth.guard';

class SecureController {
  secure() {}
  @Public()
  open() {}
}

@Public()
class PublicController {
  anything() {}
}

const ctxFor = (cls: new () => object, method: string) =>
  ({
    getClass: () => cls,
    getHandler: () => (cls.prototype as Record<string, () => void>)[method],
  }) as unknown as ExecutionContext;

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;
  let superCanActivate: jest.SpyInstance;

  beforeEach(() => {
    guard = new JwtAuthGuard(new Reflector());
    // The parent AuthGuard('jwt') needs a registered Passport strategy; stub it out.
    superCanActivate = jest
      .spyOn(Object.getPrototypeOf(JwtAuthGuard.prototype) as { canActivate: () => unknown }, 'canActivate')
      .mockReturnValue(true);
  });

  afterEach(() => jest.restoreAllMocks());

  describe('canActivate', () => {
    it('skips authentication for a @Public() handler', () => {
      expect(guard.canActivate(ctxFor(SecureController, 'open'))).toBe(true);
      expect(superCanActivate).not.toHaveBeenCalled();
    });

    it('skips authentication for a @Public() class', () => {
      expect(guard.canActivate(ctxFor(PublicController, 'anything'))).toBe(true);
      expect(superCanActivate).not.toHaveBeenCalled();
    });

    it('delegates to Passport for everything else (protected by default, D38)', () => {
      expect(guard.canActivate(ctxFor(SecureController, 'secure'))).toBe(true);
      expect(superCanActivate).toHaveBeenCalledTimes(1);
    });
  });

  describe('handleRequest', () => {
    it('returns the user when Passport validated the token', () => {
      const user = { id: 'u1' };
      expect(guard.handleRequest(null, user)).toBe(user);
    });

    it('rethrows the strategy’s own error unchanged, e.g. the 503 from a Redis outage (D51)', () => {
      const err = new ServiceUnavailableException('redis down');
      let thrown: unknown;
      try {
        guard.handleRequest(err, false);
      } catch (e) {
        thrown = e;
      }
      expect(thrown).toBe(err);
    });

    it('throws 401 when there is no user', () => {
      expect(() => guard.handleRequest(null, false)).toThrow(UnauthorizedException);
      expect(() => guard.handleRequest(null, false)).toThrow('Invalid or missing access token');
    });

    it('throws 401 when the error is not an Error instance', () => {
      expect(() => guard.handleRequest('weird', false)).toThrow(UnauthorizedException);
    });
  });
});
