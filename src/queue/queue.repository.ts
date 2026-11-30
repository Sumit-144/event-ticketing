import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { BookingNotificationView } from './queue.types';

/** Candidate URLs per query, to stay well below Postgres/Prisma bind-parameter limits. */
const REFERENCE_LOOKUP_CHUNK = 500;

/**
 * Read-only lookups for processors. Booking reads do not filter deletedAt (D20), and the
 * banner reference lookup deliberately counts soft-deleted events too (D37).
 */
@Injectable()
export class QueueRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findBookingForNotification(bookingId: string): Promise<BookingNotificationView | null> {
    const b = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        status: true,
        quantity: true,
        totalAmount: true,
        ticketCode: true,
        user: { select: { name: true, email: true } },
        ticketTier: { select: { name: true } },
        event: {
          select: {
            title: true,
            venue: true,
            city: true,
            startDate: true,
            status: true,
            deletedAt: true,
          },
        },
      },
    });
    if (!b) return null;
    return {
      id: b.id,
      status: b.status,
      quantity: b.quantity,
      totalAmount: b.totalAmount.toString(),
      ticketCode: b.ticketCode,
      userName: b.user.name,
      userEmail: b.user.email,
      tierName: b.ticketTier.name,
      eventTitle: b.event.title,
      eventVenue: b.event.venue,
      eventCity: b.event.city,
      eventStartDate: b.event.startDate,
      eventStatus: b.event.status,
      eventDeleted: b.event.deletedAt !== null,
    };
  }

  /**
   * Of the given banner URLs, returns those some event still references. Soft-deleted
   * events count as references on purpose (D37), so there is no `deletedAt` filter.
   */
  async findReferencedBannerUrls(urls: string[]): Promise<Set<string>> {
    const referenced = new Set<string>();
    for (let i = 0; i < urls.length; i += REFERENCE_LOOKUP_CHUNK) {
      const rows = await this.prisma.event.findMany({
        where: { bannerUrl: { in: urls.slice(i, i + REFERENCE_LOOKUP_CHUNK) } },
        select: { bannerUrl: true },
      });
      for (const row of rows) {
        if (row.bannerUrl) referenced.add(row.bannerUrl);
      }
    }
    return referenced;
  }
}