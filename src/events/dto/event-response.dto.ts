import { ApiProperty } from '@nestjs/swagger';
import { EventStatus } from '../../../generated/prisma/client';

/**
 * Swagger-only response models. They mirror the types in events.types.ts
 * (the source of truth for what the API returns); keep the two in sync.
 */
export class CategoryRefResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Music' })
  name!: string;
}

export class OrganizerRefResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Asha Organizer' })
  name!: string;
}

export class TicketTierResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  eventId!: string;

  @ApiProperty({ example: 'General Admission' })
  name!: string;

  @ApiProperty({ type: String, example: '1500.00' })
  price!: string;

  @ApiProperty({ example: 200 })
  totalSeats!: number;

  @ApiProperty({ example: 42 })
  bookedSeats!: number;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;
}

export class EventListItemResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Mumbai Indie Night' })
  title!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '/uploads/events/0b9c7f0e-6c53-4d9e-8d1b-3f1a2c4e5d6f.jpg',
  })
  bannerUrl!: string | null;

  @ApiProperty({ example: 'NCPA Tata Theatre' })
  venue!: string;

  @ApiProperty({ example: 'Mumbai' })
  city!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startDate!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  endDate!: Date;

  @ApiProperty({ enum: EventStatus, enumName: 'EventStatus' })
  status!: EventStatus;

  @ApiProperty({ format: 'uuid' })
  organizerId!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: () => OrganizerRefResponse })
  organizer!: OrganizerRefResponse;

  @ApiProperty({ type: () => [CategoryRefResponse] })
  categories!: CategoryRefResponse[];
}

export class EventDetailResponse extends EventListItemResponse {
  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;

  @ApiProperty({ type: () => [TicketTierResponse], description: 'Ordered by price, ascending' })
  ticketTiers!: TicketTierResponse[];
}