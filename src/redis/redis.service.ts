import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from "@nestjs/common";
import { Redis } from "ioredis";
import { AppConfigService } from "../config/config.service";

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
    // Logger instance for logging connection status
    private readonly logger = new Logger(RedisService.name);
    private redisClient: Redis;
    private lastErrorLogAt = 0;

    // Constructor initializes the Redis client with configuration from AppConfigModule
    constructor(private readonly config: AppConfigService){
        /**
         * Fails fast when Redis is unreachable: auth checks run on every request, so a
         * long reconnect wait would stall the whole API instead of denying quickly.
         */
        this.redisClient = new Redis({
            host: this.config.redisHost,
            port: this.config.redisPort,
            password: this.config.redisPassword,
            maxRetriesPerRequest: 2,
            connectTimeout: 3000,
        });
        // Without a listener ioredis prints a raw "Unhandled error event" for every failure.
        // Log at most one warning per 30 s so an outage does not flood the log.
        this.redisClient.on('error', (error) => {
            const now = Date.now();
            if (now - this.lastErrorLogAt < 30_000) return;
            this.lastErrorLogAt = now;
            this.logger.warn(`Redis connection error: ${error.message}`);
        });
    }

    // Lifecycle hook that runs when the module is initialized
    async onModuleInit() : Promise<void> {
        await this.redisClient.ping();
        this.logger.log('Connected to Redis successfully');
    }

    async onModuleDestroy() : Promise<void> {
        try {
            await this.redisClient.quit();
            this.logger.log('Redis connection closed');
        } catch (error) {
            this.logger.error('Error closing Redis connection', error);
        }
    }

    // Method to get the key value from Redis
    async get(key: string) : Promise<string | null> {
        return this.redisClient.get(key);
    }

    // Method to set the value and an optional expiration time
    async set(key: string, value: string, ttlSeconds?: number) : Promise<void> {
        if(ttlSeconds){
            await this.redisClient.set(key, value, 'EX', ttlSeconds);
        } else{
            await this.redisClient.set(key, value);
        }
    }

    // Method to delete a key from Redis
    async del(key : string) : Promise<void> {
        await this.redisClient.del(key);
    }

    // Method to check if a key exists in Redis
    async exists(key : string) : Promise<boolean>{
        const result = await this.redisClient.exists(key);
        return result === 1;
    }

    // Method to set a key with expiry
    async setWithExpiry(key : string, value : string, ttlSeconds : number) : Promise<void> {
        await this.redisClient.set(key, value, "EX", ttlSeconds);
    }

    // Method to increment a key's value
    async increment(key : string) : Promise<number>{
        return this.redisClient.incr(key);
    }

    // Method to decrement a key's value
    async decrement(key : string) : Promise<number>{
        return this.redisClient.decr(key);
    }

    // Method to SET a key with expiry only if it does not exist yet (SET ... EX ... NX)
    async setIfAbsent(key : string, value : string, ttlSeconds : number) : Promise<boolean> {
        const result = await this.redisClient.set(key, value, 'EX', ttlSeconds, 'NX');
        return result === 'OK';
    }

    /**
     * Atomically adds `delta` to a numeric key ONLY if it exists (Lua, so check + update
     * cannot interleave). Returns the new value, or null if the key is missing.
     * A plain DECRBY on a missing key would create a negative counter.
     */
    async adjustIfExists(key : string, delta : number) : Promise<number | null> {
        const result = await this.redisClient.eval(
            "if redis.call('EXISTS', KEYS[1]) == 1 then return redis.call('INCRBY', KEYS[1], ARGV[1]) end return false",
            1,
            key,
            String(delta),
        );
        return typeof result === 'number' ? result : null;
    }

    // Method to check connectivity (used by the health check)
    async ping() : Promise<string> {
        return this.redisClient.ping();
    }

    // Method to fetch all keys matching a pattern
    async keys(pattern : string) : Promise<string[]>{
        return this.redisClient.keys(pattern);
    }
}