import { ConflictException, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { BookingStatus, Role } from '../../generated/prisma/client';
import { EventsCacheService } from '../cache/events-cache.service';
import { SeatCounterService } from '../cache/seat-counter.service';
import { DomainEvents } from '../common/events/domain-events';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { BookingsRepository } from './bookings.repository';
import { BookingsService } from './bookings.service';
import type { BookingView } from './bookings.types';
import type { CreateBookingDto } from './dto/create-booking.dto';

const DAY = 24 * 60 * 60 * 1000;

/** Only the fields BookingsService reads; cast because the real view is a Prisma select. */
const makeBooking = (over: Record<string, unknown> = {}): BookingView =>
  ({
    id: 'b1',
    userId: 'u1',
    eventId: 'e1',
    ticketTierId: 't1',
    quantity: 2,
    totalAmount: { toString: () => '200' },
    ticketCode: 'TKT-1',
    status: BookingStatus.CONFIRMED,
    deletedAt: null,
    event: { startDate: new Date(Date.now() + DAY) },
    ...over,
  }) as unknown as BookingView;

const cancelledOutcome = (id: string) => ({
  kind: 'cancelled' as const,
  booking: makeBooking({ id, status: BookingStatus.CANCELLED, deletedAt: new Date() }),
  organizerId: 'org-1',
  availableSeats: 9,
});

const owner = { id: 'u1', role: Role.ATTENDEE } as AuthenticatedUser;
const stranger = { id: 'u2', role: Role.ATTENDEE } as AuthenticatedUser;
const admin = { id: 'admin-1', role: Role.ADMIN } as AuthenticatedUser;
const dto = { ticketTierId: 't1', quantity: 2 } as CreateBookingDto;

describe('BookingsService', () => {
  let service: BookingsService;
  let repo: Record<string, jest.Mock>;
  let seats: Record<string, jest.Mock>;
  let cache: Record<string, jest.Mock>;
  let emitter: { emit: jest.Mock };

  beforeEach(async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    repo = {
      getAvailableSeats: jest.fn(),
      createConfirmed: jest.fn(),
      cancelConfirmed: jest.fn(),
      findById: jest.fn(),
      findMine: jest.fn(),
      findEventStatus: jest.fn(),
      findConfirmedIdsForEvent: jest.fn(),
    };
    seats = {
      getAvailableHint: jest.fn().mockResolvedValue(null),
      correct: jest.fn().mockResolvedValue(undefined),
      applyDelta: jest.fn().mockResolvedValue(undefined),
    };
    cache = { evictDetail: jest.fn().mockResolvedValue(undefined) };
    emitter = { emit: jest.fn() };

    const moduleRef = await Test.createTestingModule({
      providers: [
        BookingsService,
        { provide: BookingsRepository, useValue: repo },
        { provide: SeatCounterService, useValue: seats },
        { provide: EventsCacheService, useValue: cache },
        { provide: EventEmitter2, useValue: emitter },
      ],
    }).compile();
    service = moduleRef.get(BookingsService);
  });

  afterEach(() => jest.restoreAllMocks());

  describe('create', () => {
    it('rejects with 409 from the Redis hint without opening a transaction', async () => {
      seats.getAvailableHint.mockResolvedValue(1);
      await expect(service.create(owner, dto)).rejects.toThrow(ConflictException);
      expect(repo.createConfirmed).not.toHaveBeenCalled();
    });

    it('lets the DB decide when the hint equals the quantity (boundary)', async () => {
      seats.getAvailableHint.mockResolvedValue(2);
      repo.createConfirmed.mockResolvedValue({ kind: 'tier_not_found' });
      await expect(service.create(owner, dto)).rejects.toThrow(NotFoundException);
      expect(repo.createConfirmed).toHaveBeenCalledTimes(1);
    });

    it('proceeds to the transaction when there is no hint (Redis down or cold)', async () => {
      seats.getAvailableHint.mockResolvedValue(null);
      repo.createConfirmed.mockResolvedValue({ kind: 'tier_not_found' });
      await expect(service.create(owner, dto)).rejects.toThrow('Ticket tier not found');
      expect(repo.createConfirmed).toHaveBeenCalledWith({
        userId: 'u1',
        ticketTierId: 't1',
        quantity: 2,
      });
    });

    it('maps event_closed STARTED and NOT_PUBLISHED to different 409 messages', async () => {
      repo.createConfirmed.mockResolvedValueOnce({ kind: 'event_closed', reason: 'STARTED' });
      await expect(service.create(owner, dto)).rejects.toThrow('already started');

      repo.createConfirmed.mockResolvedValueOnce({ kind: 'event_closed', reason: 'NOT_PUBLISHED' });
      await expect(service.create(owner, dto)).rejects.toThrow('not open for booking');
    });

    it('sold_out corrects a wrong hint and reports the seats left', async () => {
      repo.createConfirmed.mockResolvedValue({ kind: 'sold_out', availableSeats: 1 });
      await expect(service.create(owner, dto)).rejects.toThrow('Only 1 seat(s) left');
      expect(seats.correct).toHaveBeenCalledWith('t1', 1);
    });

    it('sold_out with zero seats says the tier is sold out', async () => {
      repo.createConfirmed.mockResolvedValue({ kind: 'sold_out', availableSeats: 0 });
      await expect(service.create(owner, dto)).rejects.toThrow('This tier is sold out');
    });

    it('created: adjusts the counter, evicts the detail cache, emits confirmed + audit', async () => {
      const booking = makeBooking();
      const startDate = new Date(Date.now() + DAY);
      repo.createConfirmed.mockResolvedValue({
        kind: 'created',
        booking,
        availableSeats: 8,
        event: { title: 'Gig', organizerId: 'org-1', startDate },
      });

      await expect(service.create(owner, dto)).resolves.toBe(booking);

      expect(seats.applyDelta).toHaveBeenCalledWith('t1', -2);
      expect(cache.evictDetail).toHaveBeenCalledWith('e1');
      expect(emitter.emit).toHaveBeenCalledWith(
        DomainEvents.BOOKING_CONFIRMED,
        expect.objectContaining({
          bookingId: 'b1',
          organizerId: 'org-1',
          eventTitle: 'Gig',
          availableSeats: 8,
        }),
      );
      expect(emitter.emit).toHaveBeenCalledWith(
        DomainEvents.AUDIT_LOG,
        expect.objectContaining({
          action: 'CREATE',
          entityType: 'Booking',
          before: null,
          after: expect.objectContaining({ totalAmount: '200', cancelledAt: null }),
        }),
      );
    });

    it('created: a throwing listener never fails the committed booking', async () => {
      const booking = makeBooking();
      repo.createConfirmed.mockResolvedValue({
        kind: 'created',
        booking,
        availableSeats: 8,
        event: { title: 'Gig', organizerId: 'org-1', startDate: new Date(Date.now() + DAY) },
      });
      emitter.emit.mockImplementation(() => {
        throw new Error('listener boom');
      });

      await expect(service.create(owner, dto)).resolves.toBe(booking);
    });
  });

  describe('getOne', () => {
    it('returns the owner’s booking', async () => {
      const booking = makeBooking();
      repo.findById.mockResolvedValue(booking);
      await expect(service.getOne(owner, 'b1')).resolves.toBe(booking);
    });

    it('returns 404 for someone else’s booking and for a missing one (D20)', async () => {
      repo.findById.mockResolvedValue(makeBooking());
      await expect(service.getOne(stranger, 'b1')).rejects.toThrow(NotFoundException);

      repo.findById.mockResolvedValue(null);
      await expect(service.getOne(owner, 'nope')).rejects.toThrow(NotFoundException);
    });

    it('lets an admin read any booking', async () => {
      const booking = makeBooking();
      repo.findById.mockResolvedValue(booking);
      await expect(service.getOne(admin, 'b1')).resolves.toBe(booking);
    });
  });

  describe('cancel', () => {
    it('rejects a booking that is not CONFIRMED', async () => {
      repo.findById.mockResolvedValue(makeBooking({ status: BookingStatus.CANCELLED }));
      await expect(service.cancel(owner, 'b1')).rejects.toThrow('Only confirmed');
      expect(repo.cancelConfirmed).not.toHaveBeenCalled();
    });

    it('blocks the owner after the event started, but not an admin (D19)', async () => {
      const started = makeBooking({ event: { startDate: new Date(Date.now() - 1000) } });
      repo.findById.mockResolvedValue(started);
      await expect(service.cancel(owner, 'b1')).rejects.toThrow('after the event has started');
      expect(repo.cancelConfirmed).not.toHaveBeenCalled();

      repo.cancelConfirmed.mockResolvedValue(cancelledOutcome('b1'));
      await expect(service.cancel(admin, 'b1')).resolves.toBeDefined();
    });

    it('maps a lost cancel race (not_cancellable) to 409', async () => {
      repo.findById.mockResolvedValue(makeBooking());
      repo.cancelConfirmed.mockResolvedValue({ kind: 'not_cancellable' });
      await expect(service.cancel(owner, 'b1')).rejects.toThrow('already cancelled');
    });

    it('cancelled: releases seats, evicts cache, emits cancelled + audit with before/after', async () => {
      repo.findById.mockResolvedValue(makeBooking());
      repo.cancelConfirmed.mockResolvedValue(cancelledOutcome('b1'));

      await service.cancel(owner, 'b1');

      expect(seats.applyDelta).toHaveBeenCalledWith('t1', 2);
      expect(cache.evictDetail).toHaveBeenCalledWith('e1');
      expect(emitter.emit).toHaveBeenCalledWith(
        DomainEvents.BOOKING_CANCELLED,
        expect.objectContaining({ bookingId: 'b1', organizerId: 'org-1', cancelledByUserId: 'u1' }),
      );
      expect(emitter.emit).toHaveBeenCalledWith(
        DomainEvents.AUDIT_LOG,
        expect.objectContaining({
          action: 'CANCEL',
          before: expect.objectContaining({ status: BookingStatus.CONFIRMED }),
          after: expect.objectContaining({ status: BookingStatus.CANCELLED }),
        }),
      );
    });
  });

  describe('cancelAllForEvent', () => {
    it('walks the keyset cursor page by page and counts cancelled bookings', async () => {
      const page1 = Array.from({ length: 50 }, (_, i) => `b${String(i).padStart(3, '0')}`);
      const page2 = ['b900', 'b901'];
      repo.findConfirmedIdsForEvent
        .mockResolvedValueOnce(page1)
        .mockResolvedValueOnce(page2)
        .mockResolvedValueOnce([]);
      repo.cancelConfirmed.mockImplementation((id: string) =>
        Promise.resolve(cancelledOutcome(id)),
      );

      const result = await service.cancelAllForEvent('e1', 'admin-1');

      expect(result).toEqual({ cancelled: 52, skipped: 0 });
      expect(repo.findConfirmedIdsForEvent).toHaveBeenNthCalledWith(1, 'e1', null, 50);
      expect(repo.findConfirmedIdsForEvent).toHaveBeenNthCalledWith(2, 'e1', 'b049', 50);
      expect(repo.findConfirmedIdsForEvent).toHaveBeenNthCalledWith(3, 'e1', 'b901', 50);
      expect(emitter.emit).toHaveBeenCalledWith(
        DomainEvents.BOOKING_CANCELLED,
        expect.objectContaining({ reason: 'EVENT_CANCELLED', cancelledByUserId: 'admin-1' }),
      );
    });

    it('counts already-cancelled bookings as skipped, not failures', async () => {
      repo.findConfirmedIdsForEvent.mockResolvedValueOnce(['b1']).mockResolvedValueOnce([]);
      repo.cancelConfirmed.mockResolvedValue({ kind: 'not_cancellable' });

      await expect(service.cancelAllForEvent('e1', 'admin-1')).resolves.toEqual({
        cancelled: 0,
        skipped: 1,
      });
      expect(seats.applyDelta).not.toHaveBeenCalled();
    });

    it('finishes the batch when one booking throws, then throws so BullMQ retries', async () => {
      repo.findConfirmedIdsForEvent.mockResolvedValue(['b1', 'b2']);
      repo.cancelConfirmed
        .mockRejectedValueOnce(new Error('db blip'))
        .mockResolvedValueOnce(cancelledOutcome('b2'));

      await expect(service.cancelAllForEvent('e1', 'admin-1')).rejects.toThrow('1 booking(s)');

      expect(repo.cancelConfirmed).toHaveBeenCalledTimes(2); // b2 still processed
      expect(cache.evictDetail).toHaveBeenCalledWith('e1');
      expect(repo.findConfirmedIdsForEvent).toHaveBeenCalledTimes(1); // no next page
    });
  });
});
