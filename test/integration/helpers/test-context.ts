import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import {
  EventStatus,
  PrismaClient,
  Role,
} from '../../../generated/prisma/client';
import { BookingsRepository } from '../../../src/bookings/bookings.repository';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { EventsRepository } from '../../../src/events/events.repository';

/** Larger than the biggest number of parallel calls in any test, or the race never happens. */
const POOL_SIZE = 30;

export interface TestContext {
  prisma: PrismaClient;
  repo: BookingsRepository;
  close: () => Promise<void>;
  eventsRepo: EventsRepository;
}

/**
 * Reads TEST_DATABASE_URL and refuses to run unless the database name contains "test",
 * so these tests can never touch the dev database by mistake.
 */
function getTestDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. See the integration test notes.',
    );
  }
  const dbName = new URL(url).pathname.replace(/^\//, '');
  if (!dbName.includes('test')) {
    throw new Error(
      `Refusing to run: database "${dbName}" does not look like a test database.`,
    );
  }
  return url;
}

/** A real Prisma client on the test DB plus the real BookingsRepository (no mocks, no Redis). */
export function createTestContext(): TestContext {
  const pool = new Pool({
    connectionString: getTestDatabaseUrl(),
    max: POOL_SIZE,
  });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) } as any);
  // The repository only calls Prisma methods, so a PrismaClient is a valid stand-in.
  const repo = new BookingsRepository(prisma as unknown as PrismaService);
  const eventsRepo = new EventsRepository(prisma as unknown as PrismaService);
  return {
    prisma,
    repo,
    eventsRepo,
    close: async () => {
      await prisma.$disconnect();
      // We created the pool, so we end it (guarded in case Prisma already did).
      if (!pool.ended) await pool.end();
    },
  };
}

/* Factories: every call creates fresh rows with unique ids, so tests never need cleanup. */

export function createUser(prisma: PrismaClient, role: Role = Role.ATTENDEE) {
  const id = randomUUID();
  return prisma.user.create({
    data: {
      id,
      name: `user-${id.slice(0, 8)}`,
      email: `${id}@test.local`,
      passwordHash: 'x',
      role,
    },
  });
}

export function createPublishedEvent(
  prisma: PrismaClient,
  organizerId: string,
  startsInMs = 7 * 24 * 60 * 60 * 1000,
) {
  const start = new Date(Date.now() + startsInMs);
  return prisma.event.create({
    data: {
      title: 'Integration test event',
      venue: 'Test venue',
      city: 'Test city',
      startDate: start,
      endDate: new Date(start.getTime() + 2 * 60 * 60 * 1000),
      status: EventStatus.PUBLISHED,
      organizerId,
    },
  });
}

export function createTier(
  prisma: PrismaClient,
  eventId: string,
  totalSeats: number,
  price = '100.00',
) {
  return prisma.ticketTier.create({
    data: { eventId, name: 'General', price, totalSeats },
  });
}

/** Fires `callers` bookings at the same instant and tallies the outcomes. */
export async function raceBookings(
  ctx: TestContext,
  tierId: string,
  callers: number,
  quantity: number,
) {
  const users = await Promise.all(
    Array.from({ length: callers }, () => createUser(ctx.prisma)),
  );
  const results = await Promise.allSettled(
    users.map((u) =>
      ctx.repo.createConfirmed({
        userId: u.id,
        ticketTierId: tierId,
        quantity,
      }),
    ),
  );
  const outcomes = results.flatMap((r) =>
    r.status === 'fulfilled' ? [r.value.kind] : [],
  );
  return {
    created: outcomes.filter((k) => k === 'created').length,
    soldOut: outcomes.filter((k) => k === 'sold_out').length,
    rejected: results.filter((r) => r.status === 'rejected').length,
  };
}
