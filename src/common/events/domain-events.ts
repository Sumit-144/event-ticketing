/** Names of internal domain events. Producers emit AFTER the DB commit; listeners arrive in Phase 5. */
export const DomainEvents = {
  BOOKING_CONFIRMED: 'booking.confirmed',
  BOOKING_CANCELLED: 'booking.cancelled',
  EVENT_CANCELLED: 'event.cancelled',
  AUDIT_LOG: 'audit.log',
} as const;

export interface BookingConfirmedPayload {
  bookingId: string;
  userId: string;
  eventId: string;
  eventTitle: string;
  eventStartDate: Date;
  organizerId: string;
  ticketTierId: string;
  quantity: number;
  ticketCode: string;
  /** Seats left in the tier right after this booking committed. */
  availableSeats: number;
}

export interface BookingCancelledPayload {
  bookingId: string;
  userId: string;
  eventId: string;
  organizerId: string;
  ticketTierId: string;
  quantity: number;
  /** Seats left in the tier right after the cancellation committed. */
  availableSeats: number;
  cancelledByUserId: string;
  /** Set when the booking was cancelled as a side effect of cancelling its event (D35). */
  reason?: 'EVENT_CANCELLED';
}

/** Emitted once, after an event's PUBLISHED to CANCELLED transition committed (D33). */
export interface EventCancelledPayload {
  eventId: string;
  organizerId: string;
  /** The organizer or admin who cancelled the event. */
  cancelledByUserId: string;
}

export interface AuditLogPayload {
  userId: string | null; // null = system
  entityType: string;
  entityId: string;
  action: string;
  before?: unknown;
  after?: unknown;
  ipAddress?: string;
}