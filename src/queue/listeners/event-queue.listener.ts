import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { DomainEvents, EventCancelledPayload } from '../../common/events/domain-events';
import { QueueProducer } from '../producers/queue.producer';

/**
 * Turns `event.cancelled` into the background job that cancels the event's bookings (D33).
 * Best-effort: the event already committed as CANCELLED, so an enqueue failure is logged
 * loudly and never propagates.
 */
@Injectable()
export class EventQueueListener {
  private readonly logger = new Logger(EventQueueListener.name);

  constructor(private readonly producer: QueueProducer) {}

  @OnEvent(DomainEvents.EVENT_CANCELLED, { async: true })
  async onEventCancelled(payload: EventCancelledPayload): Promise<void> {
    try {
      await this.producer.addEventCancellationJob(payload.eventId, payload.cancelledByUserId);
    } catch (error) {
      this.logger.error(
        `event.cancelled ${payload.eventId}: could not enqueue booking cancellation; ` +
          `its bookings stay CONFIRMED until handled manually: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}