import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateBookingDto, MAX_TICKETS_PER_BOOKING } from './create-booking.dto';

const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
const run = (value: unknown) =>
  pipe.transform(value, { type: 'body', metatype: CreateBookingDto }) as Promise<CreateBookingDto>;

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

const TIER_ID = '3f2b8c1e-5a47-4d3a-9b61-0c9d7e2a1f10';

describe('CreateBookingDto', () => {
  it('accepts a valid payload', async () => {
    await expect(run({ ticketTierId: TIER_ID, quantity: 2 })).resolves.toBeInstanceOf(
      CreateBookingDto,
    );
  });

  it('rejects a ticketTierId that is not a UUID', async () => {
    expect(await rejection(run({ ticketTierId: 'tier-1', quantity: 2 }))).toContain('ticketTierId');
  });

  it.each<[number, boolean]>([
    [0, false],
    [1, true],
    [MAX_TICKETS_PER_BOOKING, true],
    [MAX_TICKETS_PER_BOOKING + 1, false],
    [1.5, false],
  ])('quantity %p: accepted = %s', async (quantity, accepted) => {
    const attempt = run({ ticketTierId: TIER_ID, quantity });
    if (accepted) {
      await expect(attempt).resolves.toBeInstanceOf(CreateBookingDto);
    } else {
      expect(await rejection(attempt)).toContain('quantity');
    }
  });

  it('rejects a quantity sent as a string (JSON body, no implicit conversion)', async () => {
    expect(await rejection(run({ ticketTierId: TIER_ID, quantity: '2' }))).toContain('quantity');
  });

  it('rejects a client-supplied eventId: the event is derived from the tier', async () => {
    expect(
      await rejection(run({ ticketTierId: TIER_ID, quantity: 2, eventId: TIER_ID })),
    ).toContain('eventId');
  });
});
