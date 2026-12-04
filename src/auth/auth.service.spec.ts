import { ServiceUnavailableException, UnauthorizedException, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { Role } from '../../generated/prisma/client';
import { blacklistKey } from '../common/constants/redis-keys';
import { DomainEvents } from '../common/events/domain-events';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { sha256Hex } from '../common/utils/crypto.util';
import { AppConfigService } from '../config/config.service';
import { RedisService } from '../redis/redis.service';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto } from './dto/register.dto';
import { RefreshTokensRepository } from './refresh-tokens.repository';

const PASSWORD = 'correct-horse-9';

/** Real bcrypt hash (4 rounds = fast) so login exercises the real compare. */
const makeUser = (over: Record<string, unknown> = {}) =>
  ({
    id: 'u1',
    name: 'Asha',
    email: 'asha@example.com',
    role: Role.ATTENDEE,
    passwordHash: bcrypt.hashSync(PASSWORD, 4),
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...over,
  }) as never;

const loginDto = (over: Partial<LoginDto> = {}) =>
  ({ email: 'asha@example.com', password: PASSWORD, ...over }) as LoginDto;

const nowSeconds = () => Math.floor(Date.now() / 1000);
const makeAuthUser = (over: Partial<AuthenticatedUser> = {}): AuthenticatedUser => ({
  id: 'u1',
  email: 'asha@example.com',
  role: Role.ATTENDEE,
  jti: 'jti-1',
  exp: nowSeconds() + 600,
  ...over,
});

describe('AuthService', () => {
  let service: AuthService;
  let users: Record<string, jest.Mock>;
  let tokens: Record<string, jest.Mock>;
  let redis: Record<string, jest.Mock>;
  let jwt: { signAsync: jest.Mock };
  let emitter: { emit: jest.Mock };

  beforeEach(async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    users = { create: jest.fn(), findByEmail: jest.fn(), findById: jest.fn() };
    tokens = {
      create: jest.fn().mockResolvedValue({}),
      claim: jest.fn(),
      findByHash: jest.fn(),
      deleteFamily: jest.fn().mockResolvedValue(1),
    };
    redis = { setWithExpiry: jest.fn().mockResolvedValue(undefined) };
    jwt = { signAsync: jest.fn().mockResolvedValue('access.jwt') };
    emitter = { emit: jest.fn() };

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: users },
        { provide: RefreshTokensRepository, useValue: tokens },
        { provide: RedisService, useValue: redis },
        { provide: JwtService, useValue: jwt },
        { provide: AppConfigService, useValue: { bcryptSaltRounds: 4, jwtRefreshExpiresIn: '7d' } },
        { provide: EventEmitter2, useValue: emitter },
      ],
    }).compile();
    service = moduleRef.get(AuthService);
  });

  afterEach(() => jest.restoreAllMocks());

  describe('register', () => {
    it('stores a bcrypt hash, never the plain password', async () => {
      users.create.mockImplementation((data: { passwordHash: string }) =>
        Promise.resolve(makeUser({ passwordHash: data.passwordHash })),
      );

      await service.register({
        name: 'Asha',
        email: 'asha@example.com',
        password: PASSWORD,
        role: Role.ATTENDEE,
      } as RegisterDto);

      const saved = users.create.mock.calls[0][0] as { passwordHash: string };
      expect(saved.passwordHash).not.toBe(PASSWORD);
      expect(await bcrypt.compare(PASSWORD, saved.passwordHash)).toBe(true);
    });

    it('returns an allow-listed public user (no passwordHash)', async () => {
      users.create.mockResolvedValue(makeUser());
      const result = await service.register({
        name: 'Asha',
        email: 'asha@example.com',
        password: PASSWORD,
      } as RegisterDto);

      expect(Object.keys(result).sort()).toEqual(['createdAt', 'email', 'id', 'name', 'role']);
    });
  });

  describe('login', () => {
    it('returns tokens and the public user; the JWT payload carries sub, email, role, jti', async () => {
      users.findByEmail.mockResolvedValue(makeUser());

      const result = await service.login(loginDto());

      expect(result.accessToken).toBe('access.jwt');
      expect(result.user).not.toHaveProperty('passwordHash');
      expect(jwt.signAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          sub: 'u1',
          email: 'asha@example.com',
          role: Role.ATTENDEE,
          jti: expect.any(String),
        }),
      );
    });

    it('persists only the SHA-256 of the refresh token, never the raw value (D4)', async () => {
      users.findByEmail.mockResolvedValue(makeUser());

      const { refreshToken } = await service.login(loginDto());

      expect(tokens.create).toHaveBeenCalledWith(
        expect.objectContaining({
          tokenHash: sha256Hex(refreshToken),
          userId: 'u1',
          familyId: expect.any(String),
          expiresAt: expect.any(Date),
        }),
      );
      expect(JSON.stringify(tokens.create.mock.calls)).not.toContain(refreshToken);
    });

    it('rejects a wrong password with 401 and issues nothing', async () => {
      users.findByEmail.mockResolvedValue(makeUser());

      await expect(service.login(loginDto({ password: 'wrong-password' }))).rejects.toThrow(
        UnauthorizedException,
      );
      expect(tokens.create).not.toHaveBeenCalled();
      expect(jwt.signAsync).not.toHaveBeenCalled();
    });

    it('gives an unknown email the same 401 message as a wrong password', async () => {
      users.findByEmail.mockResolvedValue(null);
      const unknown = await service.login(loginDto()).catch((e: Error) => e);

      users.findByEmail.mockResolvedValue(makeUser());
      const wrong = await service.login(loginDto({ password: 'nope-nope' })).catch((e: Error) => e);

      expect(unknown).toBeInstanceOf(UnauthorizedException);
      expect((unknown as Error).message).toBe((wrong as Error).message);
    });
  });

  describe('refresh', () => {
    it('rotates inside the same family and issues a new pair', async () => {
      tokens.claim.mockResolvedValue(true);
      tokens.findByHash.mockResolvedValue({ userId: 'u1', familyId: 'fam-1', usedAt: new Date() });
      users.findById.mockResolvedValue(makeUser());

      const result = await service.refresh('raw-old-token');

      expect(tokens.claim).toHaveBeenCalledWith(sha256Hex('raw-old-token'), expect.any(Date));
      expect(tokens.create).toHaveBeenCalledWith(
        expect.objectContaining({ familyId: 'fam-1', userId: 'u1' }),
      );
      expect(result.accessToken).toBe('access.jwt');
      expect(result.refreshToken).not.toBe('raw-old-token');
    });

    it('reuse of a used token revokes the whole family, audits it, and returns 401 (D39)', async () => {
      tokens.claim.mockResolvedValue(false);
      tokens.findByHash.mockResolvedValue({ userId: 'u1', familyId: 'fam-1', usedAt: new Date() });
      tokens.deleteFamily.mockResolvedValue(3);

      await expect(service.refresh('stolen-token')).rejects.toThrow(UnauthorizedException);

      expect(tokens.deleteFamily).toHaveBeenCalledWith('fam-1');
      expect(emitter.emit).toHaveBeenCalledWith(
        DomainEvents.AUDIT_LOG,
        expect.objectContaining({
          userId: 'u1',
          entityType: 'RefreshTokenFamily',
          entityId: 'fam-1',
          action: 'REFRESH_TOKEN_REUSE',
          after: { revokedTokens: 3 },
        }),
      );
      expect(tokens.create).not.toHaveBeenCalled();
    });

    it('unknown or expired-unused token is a plain 401: no family revoke, no audit', async () => {
      tokens.claim.mockResolvedValue(false);

      tokens.findByHash.mockResolvedValueOnce(null);
      await expect(service.refresh('unknown')).rejects.toThrow(UnauthorizedException);

      tokens.findByHash.mockResolvedValueOnce({ userId: 'u1', familyId: 'fam-1', usedAt: null });
      await expect(service.refresh('expired')).rejects.toThrow(UnauthorizedException);

      expect(tokens.deleteFamily).not.toHaveBeenCalled();
      expect(emitter.emit).not.toHaveBeenCalled();
    });

    it('revokes the family when the user no longer exists', async () => {
      tokens.claim.mockResolvedValue(true);
      tokens.findByHash.mockResolvedValue({ userId: 'u1', familyId: 'fam-1', usedAt: new Date() });
      users.findById.mockResolvedValue(null);

      await expect(service.refresh('raw')).rejects.toThrow(UnauthorizedException);
      expect(tokens.deleteFamily).toHaveBeenCalledWith('fam-1');
      expect(tokens.create).not.toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    it('revokes the caller’s family, then blacklists the jti with the remaining TTL', async () => {
      tokens.findByHash.mockResolvedValue({ userId: 'u1', familyId: 'fam-1' });

      await service.logout(makeAuthUser(), 'raw-refresh');

      expect(tokens.findByHash).toHaveBeenCalledWith(sha256Hex('raw-refresh'));
      expect(tokens.deleteFamily).toHaveBeenCalledWith('fam-1');
      const [key, value, ttl] = redis.setWithExpiry.mock.calls[0] as [string, string, number];
      expect(key).toBe(blacklistKey('jti-1'));
      expect(value).toBe('1');
      expect(ttl).toBeGreaterThan(595);
      expect(ttl).toBeLessThanOrEqual(600);
    });

    it('ignores a refresh token that belongs to someone else but still blacklists the access token', async () => {
      tokens.findByHash.mockResolvedValue({ userId: 'someone-else', familyId: 'fam-9' });

      await service.logout(makeAuthUser(), 'foreign');

      expect(tokens.deleteFamily).not.toHaveBeenCalled();
      expect(redis.setWithExpiry).toHaveBeenCalledTimes(1);
    });

    it('is idempotent for an unknown refresh token', async () => {
      tokens.findByHash.mockResolvedValue(null);
      await expect(service.logout(makeAuthUser(), 'unknown')).resolves.toBeUndefined();
      expect(tokens.deleteFamily).not.toHaveBeenCalled();
    });

    it('skips the blacklist write when the access token has already expired', async () => {
      tokens.findByHash.mockResolvedValue(null);
      await service.logout(makeAuthUser({ exp: nowSeconds() - 5 }), 'raw');
      expect(redis.setWithExpiry).not.toHaveBeenCalled();
    });

    it('fails closed with 503 when Redis cannot take the blacklist write (D51); the family is already revoked', async () => {
      tokens.findByHash.mockResolvedValue({ userId: 'u1', familyId: 'fam-1' });
      redis.setWithExpiry.mockRejectedValue(new Error('ECONNREFUSED'));

      await expect(service.logout(makeAuthUser(), 'raw')).rejects.toThrow(
        ServiceUnavailableException,
      );
      expect(tokens.deleteFamily).toHaveBeenCalledWith('fam-1');
    });
  });
});
