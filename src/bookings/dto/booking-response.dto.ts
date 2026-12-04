import { ApiProperty } from '@nestjs/swagger';
import { BookingStatus, EventStatus } from '../../../generated/prisma/client';

/** Mirrors `BOOKING_SELECT.event` in bookings.types.ts. */
export class BookingEventDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  venue!: string;

  @ApiProperty()
  city!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startDate!: Date;

  @ApiProperty({ enum: EventStatus, enumName: 'EventStatus' })
  status!: EventStatus;
}

/** Mirrors `BOOKING_SELECT.ticketTier`. `price` is a Prisma Decimal, serialised as a string. */
export class BookingTierDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'General' })
  name!: string;

  @ApiProperty({ type: String, example: '499', description: 'Decimal serialised as a string.' })
  price!: string;
}

/** Mirrors `BookingView` (BOOKING_SELECT). Used by create, get, list and cancel. */
export class BookingResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty({ format: 'uuid' })
  eventId!: string;

  @ApiProperty({ format: 'uuid' })
  ticketTierId!: string;

  @ApiProperty({ example: 1 })
  quantity!: number;

  @ApiProperty({ type: String, example: '499', description: 'price x quantity; Decimal serialised as a string.' })
  totalAmount!: string;

  @ApiProperty({ enum: BookingStatus, enumName: 'BookingStatus' })
  status!: BookingStatus;

  @ApiProperty({ format: 'uuid' })
  ticketCode!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'Cancellation time; null while the booking is live (D20).' })
  deletedAt!: Date | null;

  @ApiProperty({ type: BookingEventDto })
  event!: BookingEventDto;

  @ApiProperty({ type: BookingTierDto })
  ticketTier!: BookingTierDto;
}