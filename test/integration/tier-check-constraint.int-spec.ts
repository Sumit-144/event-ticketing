import {
  createPublishedEvent,
  createTestContext,
  createTier,
  createUser,
  TestContext,
} from './helpers/test-context';

const CHECK_NAME = /TicketTier_bookedSeats_range_check/;

describe('TicketTier CHECK constraint (D53, real Postgres)', () => {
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

  const read = (id: string) =>
    ctx.prisma.ticketTier.findUniqueOrThrow({ where: { id } });

  it('rejects bookedSeats above totalSeats, and leaves the row unchanged', async () => {
    const tier = await freshTier(5);

    await expect(
      ctx.prisma.ticketTier.update({
        where: { id: tier.id },
        data: { bookedSeats: 6 },
      }),
    ).rejects.toThrow(CHECK_NAME);

    expect((await read(tier.id)).bookedSeats).toBe(0);
  });

  it('rejects a negative bookedSeats', async () => {
    const tier = await freshTier(5);

    await expect(
      ctx.prisma.ticketTier.update({
        where: { id: tier.id },
        data: { bookedSeats: -1 },
      }),
    ).rejects.toThrow(CHECK_NAME);
  });

  it('rejects lowering totalSeats below bookedSeats', async () => {
    const tier = await freshTier(5);
    await ctx.prisma.ticketTier.update({
      where: { id: tier.id },
      data: { bookedSeats: 3 },
    });

    await expect(
      ctx.prisma.ticketTier.update({
        where: { id: tier.id },
        data: { totalSeats: 2 },
      }),
    ).rejects.toThrow(CHECK_NAME);

    expect((await read(tier.id)).totalSeats).toBe(5);
  });

  it('allows the exact boundaries: 0 and totalSeats', async () => {
    const tier = await freshTier(5);

    await ctx.prisma.ticketTier.update({
      where: { id: tier.id },
      data: { bookedSeats: 5 },
    });
    expect((await read(tier.id)).bookedSeats).toBe(5);

    await ctx.prisma.ticketTier.update({
      where: { id: tier.id },
      data: { bookedSeats: 0 },
    });
    expect((await read(tier.id)).bookedSeats).toBe(0);
  });
});
