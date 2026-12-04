import * as Joi from 'joi';


const DURATION_PATTERN = /^\d+[smhd]$/;

const duration = (fallback: string) =>
  Joi.string()
    .pattern(DURATION_PATTERN)
    .default(fallback)
    .messages({
      'string.pattern.base': '{{#label}} must look like 30s, 15m, 2h or 7d',
    });

/**
 * When the application starts, it will validate the environment variables against this schema.
 * If any variable is missing or invalid, the application will throw an error and exit.
 */
export const validationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),

  PORT: Joi.number().default(3000),

  // Database
  DATABASE_URL: Joi.string().required(),

  // JWT
  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_EXPIRES_IN: duration('15m'),
  JWT_REFRESH_EXPIRES_IN: duration('7d'),

  // Redis
  REDIS_HOST: Joi.string().default('localhost'),
  REDIS_PORT: Joi.number().default(6379),
  REDIS_PASSWORD: Joi.string().allow('').optional(),

  // App settings
  BCRYPT_SALT_ROUNDS: Joi.number().integer().min(10).max(15).default(12),
  UPLOAD_DEST: Joi.string().default('./uploads'),
  MAX_FILE_SIZE_MB: Joi.number().default(5), // 5MB

  CORS_ORIGIN: Joi.string()
    .pattern(/^https?:\/\/[^\s,/]+(\s*,\s*https?:\/\/[^\s,/]+)*$/)
    .default('http://localhost:3001')
    .messages({
      'string.pattern.base':
        '{{#label}} must be a comma-separated list of origins like http://localhost:3001 (no "*", no trailing slash)',
    }),

  // Throttle
  THROTTLE_TTL: Joi.number().default(60000),
  THROTTLE_LIMIT: Joi.number().default(100),
  // Swagger UI at /docs: on by default everywhere except production
  SWAGGER_ENABLED: Joi.boolean().when('NODE_ENV', {
    is: 'production',
    then: Joi.boolean().default(false),
    otherwise: Joi.boolean().default(true),
  }),
});

/**
 * Passed to ConfigModule and reused by the spec, so the tests validate exactly the way the
 * app validates at boot.
 */
export const ENV_VALIDATION_OPTIONS: Joi.ValidationOptions = {
  abortEarly: true, // stop at the first problem, don't dump every error at once
  allowUnknown: true, // the process environment also holds PATH, POSTGRES_*, etc.
};