import { VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { join, resolve } from 'path';
import { AppModule } from './app.module';
import { AppConfigService } from './config/config.service';
import { SocketIoAdapter } from './notifications/socket-io.adapter';
import { UPLOADS_URL_PREFIX } from './upload/upload.constants';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(AppConfigService);
  app.enableShutdownHooks();

  // /api/v1/... for every controller. Static assets (uploads, demo page) and the
  // socket.io namespace are not Nest routes, so the prefix does not touch them.
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  // Security headers first, so static files get them too.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          scriptSrc: ["'self'", 'https://cdnjs.cloudflare.com'], // socket.io client on the demo page
          styleSrc: ["'self'"],
          connectSrc: ["'self'"], // same-origin fetch and websocket
          // Plain-HTTP dev would break if browsers upgraded every request to HTTPS.
          upgradeInsecureRequests: config.isDevelopment ? null : [],
        },
      },
      // Banners are public and may be embedded by a frontend on another origin.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  // Explicit allowlist; Bearer tokens (no cookies), so no credentials.
  app.enableCors({
    origin: config.corsOrigins,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: false,
    maxAge: 600,
  });
  app.useWebSocketAdapter(new SocketIoAdapter(app, config.corsOrigins));

  // Banners are public by design. Filenames are unique UUIDs, so they cache forever.
  app.useStaticAssets(resolve(config.uploadDest), {
    prefix: `${UPLOADS_URL_PREFIX}/`,
    index: false,
    maxAge: '7d',
    immutable: true,
    setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
  });
  app.useStaticAssets(join(__dirname, 'public'), { index: false });

  await app.listen(config.port);
}
bootstrap();