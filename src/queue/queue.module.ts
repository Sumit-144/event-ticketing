import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AppConfigService } from '../config/config.service';
import { DeadLetterService } from './dead-letter.service';
import { EmailProcessor } from './processors/email.processor';
import { ReminderProcessor } from './processors/reminder.processor';
import { TicketProcessor } from './processors/ticket.processor';
import { QueueProducer } from './producers/queue.producer';
import { QUEUES } from './queue.constants';
import { QueueRepository } from './queue.repository';
import { BookingQueueListener } from './listeners/booking-queue.listener';
import { EventQueueListener } from './listeners/event-queue.listener';
import { EventCancellationProcessor } from './processors/event-cancellation.processor';
import { BookingsModule } from '../bookings/bookings.module';
import { MaintenanceProcessor } from './processors/maintenance.processor'; 
import { AuthModule } from '../auth/auth.module'; 
import { UploadModule } from '../upload/upload.module';
import { MaintenanceScheduler } from './maintenance.scheduler'; 

/**
 * BullMQ setup (D22 to D26). Own Redis connections (never RedisService's fail-fast client),
 * in-process workers, retries with exponential backoff, bounded job retention.
 * The 'maintenance' queue (repeatable cleanup jobs) is registered here; its processor and
 * scheduler registration are added in 5e-2.
 */
@Module({
  imports: [
    BookingsModule, // for BookingsService.cancelAllForEvent (D34)
    AuthModule, // for RefreshTokensRepository 
    UploadModule, // for UploadService.listBanners
    BullModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        connection: {
          host: config.redisHost,
          port: config.redisPort,
          password: config.redisPassword,
          maxRetriesPerRequest: null, // required by BullMQ workers
        },
        defaultJobOptions: {
          attempts: 5,
          backoff: { type: 'exponential', delay: 2000 }, // 2s, 4s, 8s, 16s
          removeOnComplete: { count: 1000 },
          removeOnFail: { age: 7 * 24 * 3600 }, // keep failures 7 days
        },
      }),
    }),
    BullModule.registerQueue(
      { name: QUEUES.EMAIL },
      { name: QUEUES.TICKET },
      { name: QUEUES.REMINDER },
      { name: QUEUES.DEAD_LETTER },
      { name: QUEUES.EVENT_CANCELLATION },
      { name: QUEUES.MAINTENANCE }, // NEW (5e-2)
    ),
  ],
  providers: [
    QueueRepository,
    QueueProducer,
    DeadLetterService,
    EmailProcessor,
    TicketProcessor,
    ReminderProcessor,
    BookingQueueListener,
    EventQueueListener,
    EventCancellationProcessor,
    MaintenanceProcessor, 
    MaintenanceScheduler,
  ],
})
export class QueueModule {}