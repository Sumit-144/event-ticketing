import { readFileSync } from 'fs';
import { join } from 'path';
import { ENV_VALIDATION_OPTIONS, validationSchema } from './config.validation';

const ROOT = join(__dirname, '..', '..');

/** Same options the app boots with (shared constant), so the tests cannot drift from it. */
const validate = (env: Record<string, string>) =>
  validationSchema.validate(env, ENV_VALIDATION_OPTIONS);

/** The only two variables the schema requires. */
const REQUIRED = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
};

/** Asserts the env is accepted and returns the validated (defaulted, coerced) values. */
function accepted(over: Record<string, string> = {}): Record<string, unknown> {
  const result = validate({ ...REQUIRED, ...over });
  expect(result.error).toBeUndefined();
  return result.value as Record<string, unknown>;
}

/** Asserts the env is rejected and returns the validation message. */
function rejected(over: Record<string, string> = {}): string {
  const result = validate({ ...REQUIRED, ...over });
  expect(result.error).toBeDefined();
  return String(result.error?.message);
}

describe('config validation schema', () => {
  it('needs only DATABASE_URL and JWT_ACCESS_SECRET; everything else gets a default', () => {
    expect(accepted()).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      JWT_ACCESS_EXPIRES_IN: '15m',
      JWT_REFRESH_EXPIRES_IN: '7d',
      REDIS_HOST: 'localhost',
      REDIS_PORT: 6379,
      BCRYPT_SALT_ROUNDS: 12,
      UPLOAD_DEST: './uploads',
      MAX_FILE_SIZE_MB: 5,
      CORS_ORIGIN: 'http://localhost:3001',
      THROTTLE_TTL: 60000,
      THROTTLE_LIMIT: 100,
    });
  });

  it('stops at the first problem, like the app does at boot', () => {
    const message = String(validate({}).error?.message);
    expect(message).toContain('DATABASE_URL'); // first required variable in the schema
    expect(message).not.toContain('JWT_ACCESS_SECRET');
  });

  it('reports a missing JWT_ACCESS_SECRET when it is the only problem', () => {
    const result = validate({ DATABASE_URL: REQUIRED.DATABASE_URL });
    expect(String(result.error?.message)).toContain('JWT_ACCESS_SECRET');
  });

  it.each<[number, boolean]>([
    [31, false],
    [32, true],
  ])('JWT_ACCESS_SECRET of %i characters: accepted = %s', (length, ok) => {
    const env = { JWT_ACCESS_SECRET: 'x'.repeat(length) };
    if (ok) accepted(env);
    else expect(rejected(env)).toContain('JWT_ACCESS_SECRET');
  });

  it.each(['development', 'production', 'test'])('accepts NODE_ENV=%s', (nodeEnv) => {
    accepted({ NODE_ENV: nodeEnv });
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(rejected({ NODE_ENV: 'staging' })).toContain('NODE_ENV');
  });

  describe('token lifetimes', () => {
    it.each(['30s', '15m', '2h', '7d'])('accepts %s', (value) => {
      accepted({ JWT_ACCESS_EXPIRES_IN: value });
    });

    it.each(['15', '15 minutes', '1w', ''])('rejects %p', (value) => {
      expect(rejected({ JWT_ACCESS_EXPIRES_IN: value })).toContain('JWT_ACCESS_EXPIRES_IN');
    });

    it('applies the same rule to the refresh lifetime', () => {
      expect(rejected({ JWT_REFRESH_EXPIRES_IN: 'forever' })).toContain('JWT_REFRESH_EXPIRES_IN');
    });
  });

  describe('CORS_ORIGIN', () => {
    it.each([
      'http://localhost:3001',
      'https://app.example.com',
      'http://a.com, https://b.com:8080',
    ])('accepts %p', (value) => {
      accepted({ CORS_ORIGIN: value });
    });

    it.each([
      ['*', 'wildcard'],
      ['http://localhost:3001/', 'trailing slash'],
      ['localhost:3001', 'missing scheme'],
      ['http://a.com,', 'dangling comma'],
    ])('rejects %p (%s)', (value) => {
      expect(rejected({ CORS_ORIGIN: value })).toContain('CORS_ORIGIN');
    });
  });

  describe('SWAGGER_ENABLED default depends on NODE_ENV', () => {
    it('is on outside production', () => {
      expect(accepted({ NODE_ENV: 'development' }).SWAGGER_ENABLED).toBe(true);
    });

    it('is off in production', () => {
      expect(accepted({ NODE_ENV: 'production' }).SWAGGER_ENABLED).toBe(false);
    });

    it('can still be switched on explicitly in production', () => {
      expect(accepted({ NODE_ENV: 'production', SWAGGER_ENABLED: 'true' }).SWAGGER_ENABLED).toBe(
        true,
      );
    });
  });

  describe('type coercion', () => {
    it('turns numeric strings into numbers (env vars are always strings)', () => {
      const value = accepted({ PORT: '4000', REDIS_PORT: '6380', THROTTLE_LIMIT: '50' });
      expect(value).toMatchObject({ PORT: 4000, REDIS_PORT: 6380, THROTTLE_LIMIT: 50 });
    });

    it('rejects a non-numeric PORT', () => {
      expect(rejected({ PORT: 'abc' })).toContain('PORT');
    });

    it('allows an empty REDIS_PASSWORD (local Redis has none)', () => {
      accepted({ REDIS_PASSWORD: '' });
    });
  });
  
  describe('BCRYPT_SALT_ROUNDS', () => {
    it.each(['10', '12', '15'])('accepts %s (bounds are inclusive)', (value) => {
      expect(accepted({ BCRYPT_SALT_ROUNDS: value }).BCRYPT_SALT_ROUNDS).toBe(Number(value));
    });

    it.each([
      ['9', 'below the minimum'],
      ['16', 'above the maximum'],
      ['10.5', 'not an integer'],
      ['abc', 'not a number'],
    ])('rejects %p (%s)', (value) => {
      expect(rejected({ BCRYPT_SALT_ROUNDS: value })).toContain('BCRYPT_SALT_ROUNDS');
    });
  });
});

/* ---------- the env files that must stay in step with the schema ---------- */

const parseDotenv = (text: string): Record<string, string> =>
  Object.fromEntries(
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
      .map((line) => {
        const i = line.indexOf('=');
        return [line.slice(0, i), line.slice(i + 1)] as [string, string];
      })
      .filter(([key]) => /^[A-Z0-9_]+$/.test(key)),
  );

/** The job-level `env:` block of the CI test job (4-space indent; its entries use 6). */
function ciTestEnv(): Record<string, string> {
  const lines = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8').split(/\r?\n/);
  const start = lines.indexOf('    env:');
  expect(start).toBeGreaterThan(-1);
  const env: Record<string, string> = {};
  for (const line of lines.slice(start + 1)) {
    const match = /^ {6}([A-Z_]+): ?(.*)$/.exec(line);
    if (!match) break;
    env[match[1]] = match[2].replace(/^'(.*)'$/, '$1');
  }
  return env;
}

describe('env files stay in step with the schema', () => {
  it('the CI test-job env block is accepted by the schema', () => {
    const env = ciTestEnv();
    expect(Object.keys(env).length).toBeGreaterThanOrEqual(10); // sanity: the parser found the block
    expect(validate(env).error).toBeUndefined();
  });

  const example = () => parseDotenv(readFileSync(join(ROOT, '.env.example'), 'utf8'));

  it('.env.example documents every variable the schema knows', () => {
    const schemaKeys = Object.keys(
      (validationSchema.describe() as unknown as { keys: Record<string, unknown> }).keys,
    );
    expect(schemaKeys.length).toBeGreaterThanOrEqual(15);
    const missing = schemaKeys.filter((key) => !(key in example()));
    expect(missing).toEqual([]);
  });

  it('.env.example is valid once the placeholder secret is replaced', () => {
    // The shipped secret is a placeholder shorter than 32 characters on purpose.
    const result = validate({ ...example(), JWT_ACCESS_SECRET: 'x'.repeat(32) });
    expect(result.error).toBeUndefined();
  });
});
