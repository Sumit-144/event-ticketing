import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

@Injectable()
export class AppConfigService {
    constructor(private readonly configService: ConfigService){}

    get port(): number{
        return this.configService.get<number>('PORT')!;
    }

    get nodeEnv(): string{
        return this.configService.get<string>('NODE_ENV')!;
    }

    get isDevelopment(): boolean{
        return this.nodeEnv === 'development';
    }

    get databaseUrl(): string{
        return this.configService.get<string>('DATABASE_URL')!;
    }

    get jwtAccessSecret(): string {
        return this.configService.get<string>('JWT_ACCESS_SECRET')!;
    }

    get jwtAccessExpiresIn(): string {
        return this.configService.get<string>('JWT_ACCESS_EXPIRES_IN')!;
    }

    get jwtRefreshExpiresIn(): string {
        return this.configService.get<string>('JWT_REFRESH_EXPIRES_IN')!;
    }

    // Redis
    get redisHost(): string {
        return this.configService.get<string>('REDIS_HOST')!;
    }

    get redisPort(): number {
        return this.configService.get<number>('REDIS_PORT')!;
    }

    get redisPassword(): string | undefined {
        return this.configService.get<string>('REDIS_PASSWORD') || undefined;
    }

    // App settings
    get bcryptSaltRounds(): number {
        return this.configService.get<number>('BCRYPT_SALT_ROUNDS')!;
    }

    get uploadDest(): string {
        return this.configService.get<string>('UPLOAD_DEST')!;
    }

    get maxFileSizeMb(): number {
        return this.configService.get<number>('MAX_FILE_SIZE_MB')!;
    }

    // Throttle
    get throttleTtl(): number {
        return this.configService.get<number>('THROTTLE_TTL')!;
    }
    get throttleLimit(): number {
        return this.configService.get<number>('THROTTLE_LIMIT')!;
    }
    // CORS: CORS_ORIGIN is a comma-separated allowlist, e.g. "http://localhost:3001,https://app.example.com"
    get corsOrigins(): string[] {
        return this.configService
            .get<string>('CORS_ORIGIN')!
            .split(',')
            .map((origin) => origin.trim())
            .filter(Boolean);
    }

    // Swagger UI at /docs (see SWAGGER_ENABLED in config.validation.ts)
    get swaggerEnabled(): boolean {
        const value = this.configService.get<boolean | string>('SWAGGER_ENABLED');
        return value === true || value === 'true';
    }
}