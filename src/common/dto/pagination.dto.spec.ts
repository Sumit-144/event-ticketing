import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { PaginationDto } from './pagination.dto';

const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
// Query strings arrive as strings, so this uses type 'query'.
const run = (value: unknown) =>
  pipe.transform(value, { type: 'query', metatype: PaginationDto }) as Promise<PaginationDto>;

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

describe('PaginationDto', () => {
  it('applies defaults: page 1, limit 10, skip 0', async () => {
    const dto = await run({});
    expect(dto.page).toBe(1);
    expect(dto.limit).toBe(10);
    expect(dto.skip).toBe(0);
  });

  it('converts query strings to numbers and computes skip', async () => {
    const dto = await run({ page: '3', limit: '5' });
    expect(dto.page).toBe(3);
    expect(dto.limit).toBe(5);
    expect(dto.skip).toBe(10);
  });

  it('accepts the maximum limit of 100', async () => {
    await expect(run({ limit: '100' })).resolves.toHaveProperty('limit', 100);
  });

  it.each([
    ['page', '0'],
    ['limit', '0'],
    ['limit', '101'],
    ['page', 'abc'],
  ])('rejects %s=%s', async (field, value) => {
    expect(await rejection(run({ [field]: value }))).toContain(field);
  });

  it('rejects unknown query parameters', async () => {
    expect(await rejection(run({ sort: 'desc' }))).toContain('sort');
  });
});
