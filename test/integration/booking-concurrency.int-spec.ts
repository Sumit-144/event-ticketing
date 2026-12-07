import { BookingStatus } from '../../generated/prisma/client';
import {
  createPublishedEvent,
  createTestContext,
  createTier,
  createUser,
  TestContext,
  raceBookings,
} from './helpers/test-context';

describe('booking concurrency (real Postgres)', () => {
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

  it('never oversells: 20 parallel bookings of 1 seat on a 5-seat tier', async () => {
    const tier = await freshTier(5);

    const tally = await raceBookings(ctx, tier.id, 20, 1);

    expect(tally).toEqual({ created: 5, soldOut: 15, rejected: 0 });
    const after = await ctx.prisma.ticketTier.findUniqueOrThrow({
      where: { id: tier.id },
    });
    expect(after.bookedSeats).toBe(5);
    const live = await ctx.prisma.booking.count({
      where: { ticketTierId: tier.id, status: BookingStatus.CONFIRMED },
    });
    expect(live).toBe(5);
  });

  it('handles a partial fit: 6 callers of 3 seats on a 10-seat tier give exactly 3 winners', async () => {
    const tier = await freshTier(10);

    const tally = await raceBookings(ctx, tier.id, 6, 3);

    expect(tally).toEqual({ created: 3, soldOut: 3, rejected: 0 });
    const after = await ctx.prisma.ticketTier.findUniqueOrThrow({
      where: { id: tier.id },
    });
    expect(after.bookedSeats).toBe(9); // 1 seat is left over: nobody can take 3
  });
});
