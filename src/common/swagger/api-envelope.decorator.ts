import { applyDecorators } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { ApiExtraModels, ApiProperty, ApiResponse, getSchemaPath } from '@nestjs/swagger';
import type { SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import type { PaginationMeta } from '../interceptors/response-wrapper.interceptor';

/** Swagger model for the `meta` block that paginated responses carry. */
export class PaginationMetaDto implements PaginationMeta {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 57 })
  total!: number;
}

interface EnvelopeOptions {
  /** 201 for POSTs that create something; everything else is 200. */
  status?: 200 | 201;
  /** `data` is an array of the model. */
  isArray?: boolean;
  description?: string;
}

function buildSchema(model: Type<unknown>, isArray: boolean, paginated: boolean): SchemaObject {
  return {
    type: 'object',
    required: paginated ? ['success', 'data', 'message', 'meta'] : ['success', 'data', 'message'],
    properties: {
      success: { type: 'boolean', example: true },
      data: isArray
        ? { type: 'array', items: { $ref: getSchemaPath(model) } }
        : { $ref: getSchemaPath(model) },
      message: { type: 'string', example: 'Success' },
      ...(paginated ? { meta: { $ref: getSchemaPath(PaginationMetaDto) } } : {}),
    },
  };
}

/**
 * Documents the success envelope the ResponseWrapperInterceptor adds:
 * `{ success, data: <model>, message }`. Use `isArray` when `data` is a list.
 */
export const ApiEnvelope = (model: Type<unknown>, options: EnvelopeOptions = {}) =>
  applyDecorators(
    ApiExtraModels(model),
    ApiResponse({
      status: options.status ?? 200,
      description: options.description,
      schema: buildSchema(model, options.isArray ?? false, false),
    }),
  );

/** Same, for paginated lists: `data` is an array of the model and `meta` is added. */
export const ApiPaginatedEnvelope = (model: Type<unknown>, description?: string) =>
  applyDecorators(
    ApiExtraModels(model, PaginationMetaDto),
    ApiResponse({ status: 200, description, schema: buildSchema(model, true, true) }),
  );

/**
 * Documents a success response that has no `data` key (handlers returning void):
 * `{ success, message }`. For 204 responses use `@ApiNoContentResponse` instead.
 */
export const ApiEnvelopeNoData = (options: { status?: 200 | 201; description?: string } = {}) =>
  ApiResponse({
    status: options.status ?? 200,
    description: options.description,
    schema: {
      type: 'object',
      required: ['success', 'message'],
      properties: {
        success: { type: 'boolean', example: true },
        message: { type: 'string', example: 'Success' },
      },
    },
  });