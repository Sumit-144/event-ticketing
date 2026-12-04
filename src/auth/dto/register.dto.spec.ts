import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { RegisterDto } from './register.dto';

// Same options as the global pipe (ARCHITECTURE section 3).
const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
const run = (value: unknown) =>
  pipe.transform(value, { type: 'body', metatype: RegisterDto }) as Promise<RegisterDto>;

/** Awaits a promise that must reject with a 400 and returns the validation messages. */
async function rejection(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(BadRequestException);
    const { message } = (e as BadRequestException).getResponse() as { message: string[] };
    return message.join(' | ');
  }
  throw new Error('Expected validation to fail, but it passed');
}

const valid = { name: 'Asha Rao', email: 'asha@example.com', password: 'correct-horse-9' };

describe('RegisterDto', () => {
  it('accepts a valid payload; role is optional', async () => {
    const dto = await run(valid);
    expect(dto).toBeInstanceOf(RegisterDto);
    expect(dto.role).toBeUndefined();
  });

  it('trims the name and normalizes the email', async () => {
    const dto = await run({ ...valid, name: '  Asha Rao  ', email: '  Asha@Example.COM ' });
    expect(dto.name).toBe('Asha Rao');
    expect(dto.email).toBe('asha@example.com');
  });

  it('rejects a name that is too short after trimming', async () => {
    expect(await rejection(run({ ...valid, name: ' a ' }))).toContain('name');
  });

  it('rejects an invalid email', async () => {
    expect(await rejection(run({ ...valid, email: 'not-an-email' }))).toContain('email');
  });

  it('rejects an empty body with a message per required field', async () => {
    const msg = await rejection(run({}));
    expect(msg).toContain('name');
    expect(msg).toContain('email');
    expect(msg).toContain('password');
  });

  it.each<[number, boolean]>([
    [7, false],
    [8, true],
    [72, true],
    [73, false],
  ])('password of %i characters: accepted = %s', async (length, accepted) => {
    const attempt = run({ ...valid, password: 'a'.repeat(length) });
    if (accepted) {
      await expect(attempt).resolves.toBeInstanceOf(RegisterDto);
    } else {
      expect(await rejection(attempt)).toContain('password');
    }
  });

  it('accepts ORGANIZER as a self-assigned role', async () => {
    const dto = await run({ ...valid, role: 'ORGANIZER' });
    expect(dto.role).toBe('ORGANIZER');
  });

  it('never lets a caller self-assign ADMIN', async () => {
    expect(await rejection(run({ ...valid, role: 'ADMIN' }))).toContain('role');
  });

  it('rejects unknown fields (forbidNonWhitelisted)', async () => {
    expect(await rejection(run({ ...valid, isAdmin: true }))).toContain('isAdmin');
  });
});
