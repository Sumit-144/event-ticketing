import {
  EventStatus,
  Prisma,
  PrismaClient,
} from '../../generated/prisma/client';
import {
  createPublishedEvent,
  createTestContext,
  createTier,
  createUser,
  TestContext,
} from './helpers/test-context';

/**
 * Holds FOR SHARE on an event row, exactly like an in-flight booking does,
 * until `release()` is called.
 */
function holdShareLock(prisma: PrismaClient, eventId: string) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let locked!: () => void;
  const isLocked = new Promise<void>((resolve) => (locked = resolve));

  const done = prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM "Event" WHERE id = ${eventId} FOR SHARE`,
      );
      locked();
      await gate;
    },
    { timeout: 10_000 },
  );
  return { release, done, ready: Promise.race([isLocked, done]) };
}

/** True if `p` has not settled after `ms`. */
async function stillPendingAfter(
  p: Promise<unknown>,
  ms: number,
): Promise<boolean> {
  const result = await Promise.race([
    p.then(() => 'settled'),
    new Promise<string>((resolve) => setTimeout(() => resolve('pending'), ms)),
  ]);
  return result === 'pending';
}

describe('event locking (real Postgres)', () => {
  let ctx: TestContext;

  beforeAll(() => {
    ctx = createTestContext();
  });
  afterAll(() => ctx.close());

  async function freshEventWithTier(seats = 10) {
    const organizer = await createUser(ctx.prisma);
    const event = await createPublishedEvent(ctx.prisma, organizer.id);
    const tier = await createTier(ctx.prisma, event.id, seats);
    return { event, tier };
  }

  it('booking vs event delete (D21): never a deleted event with a live booking', async () => {
    for (let round = 0; round < 40; round++) {
      const { event, tier } = await freshEventWithTier();
      const attendee = await createUser(ctx.prisma);

      const [booking, deleted] = await Promise.all([
        ctx.repo.createConfirmed({
          userId: attendee.id,
          ticketTierId: tier.id,
          quantity: 1,
        }),
        ctx.eventsRepo.softDeleteIfNoLiveBookings(event.id),
      ]);

      // Only two outcomes are legal: the booking won, or the delete won.
      expect(`${booking.kind}+${deleted}`).toMatch(
        /^(created\+has_live_bookings|tier_not_found\+deleted)$/,
      );

      // And the database must agree with what the calls reported.
      const row = await ctx.prisma.event.findUniqueOrThrow({
        where: { id: event.id },
      });
      const live = await ctx.prisma.booking.count({
        where: { eventId: event.id, status: 'CONFIRMED', deletedAt: null },
      });
      expect(row.deletedAt !== null && live > 0).toBe(false);
    }
  }, 60_000);

  it('status change waits for an in-flight booking (D18), then succeeds', async () => {
    const { event } = await freshEventWithTier();
    const booking = holdShareLock(ctx.prisma, event.id);
    await booking.ready;

    const transition = ctx.eventsRepo.transitionStatus(
      event.id,
      EventStatus.PUBLISHED,
      EventStatus.CANCELLED,
    );
    expect(await stillPendingAfter(transition, 400)).toBe(true); // blocked behind the share lock

    booking.release();
    await booking.done;
    await expect(transition).resolves.toBe(true);
  });

  it('event delete waits for an in-flight booking (D21), then succeeds', async () => {
    const { event } = await freshEventWithTier();
    const booking = holdShareLock(ctx.prisma, event.id);
    await booking.ready;

    const deletion = ctx.eventsRepo.softDeleteIfNoLiveBookings(event.id);
    expect(await stillPendingAfter(deletion, 400)).toBe(true);

    booking.release();
    await booking.done;
    await expect(deletion).resolves.toBe('deleted'); // the lock holder wrote no booking
  });

  it('delete is refused while a live booking exists, and allowed after it is cancelled', async () => {
    const { event, tier } = await freshEventWithTier();
    const attendee = await createUser(ctx.prisma);
    const outcome = await ctx.repo.createConfirmed({
      userId: attendee.id,
      ticketTierId: tier.id,
      quantity: 1,
    });
    if (outcome.kind !== 'created')
      throw new Error(`setup failed: ${outcome.kind}`);

    await expect(
      ctx.eventsRepo.softDeleteIfNoLiveBookings(event.id),
    ).resolves.toBe('has_live_bookings');
    await ctx.repo.cancelConfirmed(outcome.booking.id);
    await expect(
      ctx.eventsRepo.softDeleteIfNoLiveBookings(event.id),
    ).resolves.toBe('deleted');
  });
});
