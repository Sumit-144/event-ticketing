import { VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { join, resolve } from 'path';
import { AppModule } from './app.module';
import { AppConfigService } from './config/config.service';
import { SocketIoAdapter } from './notifications/socket-io.adapter';
import { UPLOADS_URL_PREFIX } from './upload/upload.constants';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';

/** Swagger UI paths: /docs, its assets, and the raw spec (/docs-json, /docs-yaml). */
const DOCS_PATH = /^\/docs(-json|-yaml)?(\/|$)/;

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(AppConfigService);
  app.enableShutdownHooks();

  // /api/v1/... for every controller. Static assets (uploads, demo page) and the
  // socket.io namespace are not Nest routes, so the prefix does not touch them.
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  // Security headers first, so static files get them too.
  // Two policies: strict everywhere (D48), and a /docs-only one because Swagger UI
  // injects inline styles. Scripts stay 'self' (the UI's init script is a served file).
  const upgradeInsecureRequests = config.isDevelopment ? null : []; // plain-HTTP dev breaks if every request is upgraded
  const strictHelmet = helmet({
    contentSecurityPolicy: {
      directives: {
        scriptSrc: ["'self'", 'https://cdnjs.cloudflare.com'], // socket.io client on the demo page
        styleSrc: ["'self'"],
        connectSrc: ["'self'"], // same-origin fetch and websocket
        upgradeInsecureRequests,
      },
    },
    // Banners are public and may be embedded by a frontend on another origin.
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  });
  const docsHelmet = helmet({
    contentSecurityPolicy: {
      directives: {
        styleSrc: ["'self'", "'unsafe-inline'"],
        upgradeInsecureRequests,
      },
    },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  });
  app.use((req: Request, res: Response, next: NextFunction) =>
    (DOCS_PATH.test(req.path) ? docsHelmet : strictHelmet)(req, res, next),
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

  // API docs at /docs (outside the /api prefix, not versioned). Off in production by default.
  if (config.swaggerEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Event Ticketing API')
      .setDescription('Events, ticket tiers, bookings and real-time seat updates.')
      .setVersion('1.0')
      .addBearerAuth() // matches the @ApiBearerAuth() already on the controllers
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document, {
      swaggerOptions: { persistAuthorization: true }, // token survives a page refresh
    });
  }
  await app.listen(config.port);
}
bootstrap();