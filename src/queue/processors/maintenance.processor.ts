import { Logger } from '@nestjs/common';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, UnrecoverableError } from 'bullmq';
import { RefreshTokensRepository } from '../../auth/refresh-tokens.repository';
import { UploadService } from '../../upload/upload.service';
import { DeadLetterService } from '../dead-letter.service';
import {
  BANNER_CLEANUP_MAX_DELETIONS,
  BANNER_CLEANUP_MIN_AGE_MS,
  JOB_NAMES,
  QUEUES,
} from '../queue.constants';
import { QueueRepository } from '../queue.repository';

/**
 * Repeatable housekeeping jobs (D36, D37). One queue, one worker, dispatched by job name.
 * Concurrency 1: maintenance runs never overlap.
 */
@Processor(QUEUES.MAINTENANCE, { concurrency: 1 })
export class MaintenanceProcessor extends WorkerHost {
  private readonly logger = new Logger(MaintenanceProcessor.name);

  constructor(
    private readonly refreshTokens: RefreshTokensRepository,
    private readonly uploads: UploadService,
    private readonly repo: QueueRepository,
    private readonly deadLetter: DeadLetterService,
  ) {
    super();
  }

  async process(job: Job): Promise<Record<string, number>> {
    switch (job.name) {
      case JOB_NAMES.PURGE_REFRESH_TOKENS:
        return this.purgeRefreshTokens();
      case JOB_NAMES.CLEANUP_BANNERS:
        return this.cleanupBanners();
      default:
        // Retrying a job nobody handles can never succeed.
        throw new UnrecoverableError(`Unknown maintenance job '${job.name}'`);
    }
  }

  /** Deletes expired refresh-token rows (D37). */
  private async purgeRefreshTokens(): Promise<{ deleted: number }> {
    const deleted = await this.refreshTokens.deleteExpired(new Date());
    this.logger.log(`Purged ${deleted} expired refresh token(s)`);
    return { deleted };
  }

  /**
   * Deletes banner files that no event references (soft-deleted events count as references),
   * are older than 24 h, and match our generated filename pattern. At most 200 deletions per
   * run, oldest first (D37). Old files cannot become referenced mid-run: URLs are never reused.
   */
  private async cleanupBanners(): Promise<Record<string, number>> {
    const now = Date.now();
    const scanned = await this.uploads.listBanners();
    const old = scanned
      .filter((f) => now - f.mtimeMs > BANNER_CLEANUP_MIN_AGE_MS)
      .sort((a, b) => a.mtimeMs - b.mtimeMs);

    const referenced = old.length
      ? await this.repo.findReferencedBannerUrls(old.map((f) => f.url))
      : new Set<string>();
    const orphans = old.filter((f) => !referenced.has(f.url));

    let deleted = 0;
    for (const file of orphans) {
      if (deleted >= BANNER_CLEANUP_MAX_DELETIONS) break;
      if (await this.uploads.deleteBanner(file.url)) deleted++;
    }

    this.logger.log(
      `Banner cleanup: scanned=${scanned.length} old=${old.length} orphans=${orphans.length} deleted=${deleted}`,
    );
    return { scanned: scanned.length, old: old.length, orphans: orphans.length, deleted };
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job | undefined, error: Error): Promise<void> {
    await this.deadLetter.captureIfExhausted(QUEUES.MAINTENANCE, job, error);
  }
}