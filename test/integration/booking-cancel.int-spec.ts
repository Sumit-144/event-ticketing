import { BookingStatus } from '../../generated/prisma/client';
import {
  createPublishedEvent,
  createTestContext,
  createTier,
  createUser,
  raceBookings,
  TestContext,
} from './helpers/test-context';

describe('cancel races (real Postgres)', () => {
  let ctx: TestContext;

  beforeAll(() => {
    ctx = createTestContext();
  });
  afterAll(() => ctx.close());

  async function freshTier(totalSeats: number) {
    const organizer = await createUser(ctx.prisma);
    const event = await createPublishedEvent(ctx.prisma, organizer.id);
    return createTier(ctx.prisma, event.id, totalSeats);
  }

  /** Books `quantity` seats sequentially and returns the booking id. */
  async function book(tierId: string, quantity: number): Promise<string> {
    const user = await createUser(ctx.prisma);
    const outcome = await ctx.repo.createConfirmed({
      userId: user.id,
      ticketTierId: tierId,
      quantity,
    });
    if (outcome.kind !== 'created')
      throw new Error(`setup booking failed: ${outcome.kind}`);
    return outcome.booking.id;
  }

  /** The invariant every test ends with: the counter equals the live bookings, within bounds. */
  async function expectTierConsistent(tierId: string) {
    const tier = await ctx.prisma.ticketTier.findUniqueOrThrow({
      where: { id: tierId },
    });
    const live = await ctx.prisma.booking.aggregate({
      where: { ticketTierId: tierId, status: BookingStatus.CONFIRMED },
      _sum: { quantity: true },
    });
    expect(tier.bookedSeats).toBe(live._sum.quantity ?? 0);
    expect(tier.bookedSeats).toBeGreaterThanOrEqual(0);
    expect(tier.bookedSeats).toBeLessThanOrEqual(tier.totalSeats);
  }

  it('10 concurrent cancels of one booking: exactly one wins, seats released once (D19)', async () => {
    const tier = await freshTier(10);
    const bookingId = await book(tier.id, 3);

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => ctx.repo.cancelConfirmed(bookingId)),
    );

    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(0);
    const kinds = results.flatMap((r) =>
      r.status === 'fulfilled' ? [r.value.kind] : [],
    );
    expect(kinds.filter((k) => k === 'cancelled')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'not_cancellable')).toHaveLength(9);

    const tier2 = await ctx.prisma.ticketTier.findUniqueOrThrow({
      where: { id: tier.id },
    });
    expect(tier2.bookedSeats).toBe(0); // 3 released once, not 3 x 10
    await expectTierConsistent(tier.id);
  });

  it('cancelling an already cancelled booking is not_cancellable and changes nothing', async () => {
    const tier = await freshTier(10);
    const bookingId = await book(tier.id, 2);

    expect((await ctx.repo.cancelConfirmed(bookingId)).kind).toBe('cancelled');
    expect((await ctx.repo.cancelConfirmed(bookingId)).kind).toBe(
      'not_cancellable',
    );
    await expectTierConsistent(tier.id);
  });

  it('book vs cancel on a full tier: counter always matches live bookings', async () => {
    const tier = await freshTier(5);
    const ids = await Promise.all(
      Array.from({ length: 5 }, () => book(tier.id, 1)),
    );

    // Free all 5 seats while 10 new callers fight for them, all at once.
    const [cancels, tally] = await Promise.all([
      Promise.allSettled(ids.map((id) => ctx.repo.cancelConfirmed(id))),
      raceBookings(ctx, tier.id, 10, 1),
    ]);

    expect(cancels.filter((r) => r.status === 'rejected')).toHaveLength(0);
    expect(tally.rejected).toBe(0);
    expect(tally.created).toBeLessThanOrEqual(5);
    await expectTierConsistent(tier.id);
  });
});
