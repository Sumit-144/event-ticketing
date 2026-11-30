import { Logger } from '@nestjs/common';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, UnrecoverableError } from 'bullmq';
import { BookingsService, CancelAllResult } from '../../bookings/bookings.service';
import { DeadLetterService } from '../dead-letter.service';
import { QUEUES } from '../queue.constants';
import type { EventCancellationJobData } from '../queue.types';

/**
 * Cancels every live booking of a cancelled event (D33, D34). Concurrency 1: the work is
 * many small transactions, so parallel events would only compete for DB connections.
 * Retry-safe: already-cancelled bookings are skipped.
 */
@Processor(QUEUES.EVENT_CANCELLATION, { concurrency: 1 })
export class EventCancellationProcessor extends WorkerHost {
  private readonly logger = new Logger(EventCancellationProcessor.name);

  constructor(
    private readonly bookings: BookingsService,
    private readonly deadLetter: DeadLetterService,
  ) {
    super();
  }

  async process(job: Job<EventCancellationJobData>): Promise<CancelAllResult> {
    const { eventId, cancelledByUserId } = job.data;

    // Fire-time re-check: never trust the assumptions a job was created with.
    if (!(await this.bookings.isEventCancelled(eventId))) {
      throw new UnrecoverableError(`Event ${eventId} is not CANCELLED; refusing to cancel bookings`);
    }

    const result = await this.bookings.cancelAllForEvent(eventId, cancelledByUserId);
    this.logger.log(
      `Event ${eventId}: cancelled ${result.cancelled} booking(s), skipped ${result.skipped}`,
    );
    return result;
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job | undefined, error: Error): Promise<void> {
    await this.deadLetter.captureIfExhausted(QUEUES.EVENT_CANCELLATION, job, error);
  }
}