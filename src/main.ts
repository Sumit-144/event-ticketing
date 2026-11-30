import { NestFactory } from '@nestjs/core';
import { VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { resolve, join } from 'path';
import { AppModule } from './app.module';
import { AppConfigService } from './config/config.service';
import { UPLOADS_URL_PREFIX } from './upload/upload.constants';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(AppConfigService);
  app.enableShutdownHooks();
  // /api/v1/... for every controller. Static assets (uploads, demo page) and the
  // socket.io namespace are not Nest routes, so the prefix does not touch them.
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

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