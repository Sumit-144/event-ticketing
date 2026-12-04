import { Logger, ServiceUnavailableException } from '@nestjs/common';

const logger = new Logger('RedisFailClosed');

/**
 * Runs a Redis operation on the auth path. Auth fails closed (D5): if Redis cannot answer,
 * the request is rejected, but with 503 ("dependency down, retry") instead of a 500 ("bug").
 * Wrap only the Redis call itself, so unrelated errors still surface as 500.
 */
export async function failClosedOnRedis<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    logger.warn(`Redis unavailable on the auth path: ${error instanceof Error ? error.message : String(error)}`);
    throw new ServiceUnavailableException('Authentication service temporarily unavailable');
  }
}