/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-empty-function */
import 'reflect-metadata';
import { Controller, Get, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard } from '@nestjs/throttler';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { AppModule } from '../app.module';
import { IS_PUBLIC_KEY } from '../common/decorators/public.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';

type Cls = new (...args: never[]) => object;

/** Metadata key @nestjs/swagger uses for @ApiResponse (its API_RESPONSE). */
const API_RESPONSE = 'swagger/apiResponse';

/* ---------- discovery: no hard-coded class names, so new files are covered automatically ---------- */

const SRC = join(__dirname, '..');
const sourceFiles = readdirSync(SRC, { recursive: true })
  .map((f) => String(f))
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts') && !f.endsWith('.d.ts'))
  .map((f) => join(SRC, f));

/** Exported classes of a file. `main.ts` is never required (it would boot the app). */
const exportedClasses = (file: string): Cls[] =>
  Object.values(require(file) as Record<string, unknown>).filter(
    (v): v is Cls => typeof v === 'function' && /^class\b/.test(Function.prototype.toString.call(v)),
  );

const controllers = sourceFiles.filter((f) => f.endsWith('.controller.ts')).flatMap(exportedClasses);
const moduleClasses = sourceFiles.filter((f) => f.endsWith('.module.ts')).flatMap(exportedClasses);
const listenerOrProcessorClasses = sourceFiles
  .filter((f) => /@OnEvent\(|@Processor\(/.test(readFileSync(f, 'utf8')))
  .flatMap(exportedClasses);

/* ---------- route model read from Nest's own decorator metadata ---------- */

interface Route {
  label: string; // e.g. "GET /events/:id (EventsController.findOne)"
  method: string;
  segments: string[];
  handler: object;
  controller: Cls;
}

const asArray = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : [String(v ?? '')]);
const split = (p: string) => p.split('/').filter(Boolean);
const isParam = (segment: string) => segment.startsWith(':');
const key = (r: Pick<Route, 'method' | 'segments'>) => `${r.method} /${r.segments.join('/')}`;

/** Routes of one controller in declaration order (the order Express registers them). */
function routesOf(controller: Cls): Route[] {
  const bases = asArray(Reflect.getMetadata(PATH_METADATA, controller));
  const proto = controller.prototype as Record<string, unknown>;
  return Object.getOwnPropertyNames(proto).flatMap((name) => {
    const handler = proto[name];
    if (typeof handler !== 'function') return [];
    const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
    if (method === undefined) return [];
    return bases.flatMap((base) =>
      asArray(Reflect.getMetadata(PATH_METADATA, handler)).map((path) => {
        const segments = [...split(base), ...split(path)];
        const m = RequestMethod[method];
        return {
          label: `${m} /${segments.join('/')} (${controller.name}.${name})`,
          method: m,
          segments,
          handler,
          controller,
        };
      }),
    );
  });
}

/** An earlier param route that would capture a later, more specific static route. */
function shadowedRoutes(routes: Route[]): string[] {
  const problems: string[] = [];
  routes.forEach((later, j) => {
    for (const earlier of routes.slice(0, j)) {
      if (earlier.method !== later.method || earlier.segments.length !== later.segments.length) continue;
      const captures = earlier.segments.every((s, i) => isParam(s) || s === later.segments[i]);
      const moreSpecific = earlier.segments.some((s, i) => isParam(s) && !isParam(later.segments[i]));
      if (captures && moreSpecific) {
        problems.push(`${earlier.label} is declared before ${later.label} and captures it`);
      }
    }
  });
  return problems;
}

const allRoutes = controllers.flatMap(routesOf);

const isPublic = (r: Route): boolean =>
  Boolean(Reflect.getMetadata(IS_PUBLIC_KEY, r.handler) ?? Reflect.getMetadata(IS_PUBLIC_KEY, r.controller));

/* ---------- tests ---------- */

describe('architecture: discovery sanity (guards against tests that pass because they found nothing)', () => {
  it('finds all controllers and routes', () => {
    expect(controllers.length).toBeGreaterThanOrEqual(6); // users, health, categories, bookings, auth, events
    expect(allRoutes.length).toBeGreaterThan(20);
  });

  it('finds the listeners and processors', () => {
    // 5 processors + booking/event/notifications listeners (+ AuditService)
    expect(listenerOrProcessorClasses.length).toBeGreaterThanOrEqual(8);
  });
});

describe('architecture: global guard chain (D38)', () => {
  it('runs Throttler, then JWT auth, then Roles: RolesGuard needs req.user', () => {
    const providers = (Reflect.getMetadata('providers', AppModule) ?? []) as unknown[];
    const guards = providers
      .filter((p): p is { provide: unknown; useClass: unknown } => !!p && typeof p === 'object')
      .filter((p) => p.provide === APP_GUARD)
      .map((p) => p.useClass);
    expect(guards).toEqual([ThrottlerGuard, JwtAuthGuard, RolesGuard]);
  });
});

describe('architecture: route order (static routes before param routes)', () => {
  it.each(controllers.map((c) => [c.name, c] as const))('%s has no shadowed routes', (_name, controller) => {
    expect(shadowedRoutes(routesOf(controller))).toEqual([]);
  });

  it('detector self-test: flags a param route declared before a static one', () => {
    @Controller('things')
    class BadOrder {
      @Get(':id') one() {}
      @Get('mine') mine() {}
    }
    expect(shadowedRoutes(routesOf(BadOrder))).toHaveLength(1);
  });

  it('detector self-test: accepts the correct order', () => {
    @Controller('things')
    class GoodOrder {
      @Get('mine') mine() {}
      @Get(':id') one() {}
    }
    expect(shadowedRoutes(routesOf(GoodOrder))).toEqual([]);
  });
});

describe('architecture: @Public() coverage', () => {
  it('only these routes are public; adding one must be a deliberate edit to this list', () => {
    const publicRoutes = allRoutes.filter(isPublic).map(key).sort();
    expect(publicRoutes).toMatchSnapshot();
  });
});

describe('architecture: every route documents a 2xx response in Swagger', () => {
  it('sanity: the metadata key finds documentation on real routes', () => {
    const documented = allRoutes.filter(
      (r) => Reflect.getMetadata(API_RESPONSE, r.handler) !== undefined,
    );
    expect(documented.length).toBeGreaterThan(10);
  });

  it('has a 2xx entry (with a schema or type unless it is a 204) on every handler', () => {
    type Doc = Record<string, { schema?: unknown; type?: unknown }>;
    const offenders = allRoutes
      .filter((r) => {
        const docs = {
          ...((Reflect.getMetadata(API_RESPONSE, r.controller) as Doc) ?? {}),
          ...((Reflect.getMetadata(API_RESPONSE, r.handler) as Doc) ?? {}),
        };
        const success = Object.entries(docs).filter(([status]) => status.startsWith('2'));
        return success.length === 0 || !success.every(([s, d]) => s === '204' || d.schema || d.type);
      })
      .map((r) => r.label);
    expect(offenders).toEqual([]);
  });
});

describe('architecture: listeners and processors are registered', () => {
  it('every @OnEvent / @Processor class is in some module’s providers', () => {
    const registered = new Set<unknown>(
      moduleClasses
        .flatMap((m) => (Reflect.getMetadata('providers', m) ?? []) as unknown[])
        .map((p) => (p && typeof p === 'object' && 'useClass' in p ? (p as { useClass: unknown }).useClass : p)),
    );
    const missing = listenerOrProcessorClasses.filter((c) => !registered.has(c)).map((c) => c.name);
    expect(missing).toEqual([]);
  });
});
