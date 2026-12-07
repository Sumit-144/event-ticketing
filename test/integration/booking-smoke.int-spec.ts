import {
  createPublishedEvent,
  createTestContext,
  createTier,
  createUser,
  TestContext,
} from './helpers/test-context';

describe('integration setup (smoke)', () => {
  let ctx: TestContext;

  beforeAll(() => {
    ctx = createTestContext();
  });
  afterAll(() => ctx.close());

  it('books one seat against the real database', async () => {
    const organizer = await createUser(ctx.prisma);
    const attendee = await createUser(ctx.prisma);
    const event = await createPublishedEvent(ctx.prisma, organizer.id);
    const tier = await createTier(ctx.prisma, event.id, 5);

    const outcome = await ctx.repo.createConfirmed({
      userId: attendee.id,
      ticketTierId: tier.id,
      quantity: 2,
    });

    expect(outcome.kind).toBe('created');
    const after = await ctx.prisma.ticketTier.findUniqueOrThrow({
      where: { id: tier.id },
    });
    expect(after.bookedSeats).toBe(2);
  });

  it('refuses a database whose name does not contain "test"', () => {
    const saved = process.env.TEST_DATABASE_URL;
    process.env.TEST_DATABASE_URL =
      'postgresql://u:p@localhost:5433/event_ticketing';
    expect(() => createTestContext()).toThrow('Refusing to run');
    process.env.TEST_DATABASE_URL = saved;
  });
});
