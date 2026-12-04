import type {Response} from 'express';
import {ZodError} from 'zod';
import {DatabaseAccessError} from '../db/authStore.ts';
import {DomainServiceError} from '../modules/core/coreDataService.ts';

export function handleDomainRouteError(
  res: Response,
  error: unknown,
  fallbackMessage = 'Unexpected service error.',
): void {
  if (error instanceof DomainServiceError || error instanceof DatabaseAccessError) {
    res.status(error.statusCode).json({
      errorCode: error.code,
      message: error.message,
    });
    return;
  }

  if (error instanceof ZodError) {
    res.status(400).json({
      errorCode: 'VALIDATION_ERROR',
      message: error.issues.map((i) => i.message).join('; ') || 'Invalid input',
    });
    return;
  }

  res.status(500).json({
    errorCode: 'INTERNAL_ERROR',
    message: fallbackMessage,
  });
}
