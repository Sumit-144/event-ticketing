/* eslint-disable @typescript-eslint/no-empty-function */
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../../../generated/prisma/client';
import { Roles } from '../decorators/roles.decorator';
import { RolesGuard } from './roles.guard';

// Real decorators on throwaway controllers: the guard reads real metadata via a real Reflector.
class OpenController {
  open() {}
  @Roles()
  emptyRoles() {}
  @Roles(Role.ORGANIZER)
  organizerOnly() {}
}

@Roles(Role.ADMIN)
class AdminClassController {
  adminByClass() {}
  @Roles(Role.ORGANIZER)
  organizerOverride() {}
}

const ctxFor = (cls: new () => object, method: string, user?: { role: Role }) =>
  ({
    getClass: () => cls,
    getHandler: () => (cls.prototype as Record<string, () => void>)[method],
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  }) as unknown as ExecutionContext;

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  it('allows any caller when no @Roles() is present (even without a user)', () => {
    expect(guard.canActivate(ctxFor(OpenController, 'open'))).toBe(true);
  });

  it('treats an empty @Roles() as no restriction', () => {
    expect(guard.canActivate(ctxFor(OpenController, 'emptyRoles'))).toBe(true);
  });

  it('allows a user whose role is listed', () => {
    const ctx = ctxFor(OpenController, 'organizerOnly', { role: Role.ORGANIZER });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('rejects a user whose role is not listed with 403', () => {
    const ctx = ctxFor(OpenController, 'organizerOnly', { role: Role.ATTENDEE });
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('rejects a missing user when roles are required', () => {
    expect(() => guard.canActivate(ctxFor(OpenController, 'organizerOnly'))).toThrow(
      ForbiddenException,
    );
  });

  it('reads class-level roles when the handler has none', () => {
    expect(
      guard.canActivate(ctxFor(AdminClassController, 'adminByClass', { role: Role.ADMIN })),
    ).toBe(true);
    expect(() =>
      guard.canActivate(ctxFor(AdminClassController, 'adminByClass', { role: Role.ATTENDEE })),
    ).toThrow(ForbiddenException);
  });

  it('handler roles override class roles, and admin is not implicit (D38)', () => {
    expect(
      guard.canActivate(
        ctxFor(AdminClassController, 'organizerOverride', { role: Role.ORGANIZER }),
      ),
    ).toBe(true);
    expect(() =>
      guard.canActivate(ctxFor(AdminClassController, 'organizerOverride', { role: Role.ADMIN })),
    ).toThrow(ForbiddenException);
  });
});
