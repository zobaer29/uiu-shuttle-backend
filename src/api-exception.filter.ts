import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { STATUS_CODES } from 'node:http';
import type { Response } from 'express';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    if (response.headersSent) { response.end(); return; }
    let status = 500;
    let message: string | string[] = 'Internal server error';
    const error = exception as { code?: string; type?: string } | null;
    if (exception instanceof HttpException) {
      status = exception.getStatus();
      if (status < 500) {
        const body = exception.getResponse();
        const detail = typeof body === 'string' ? body : (body as { message?: string | string[] }).message;
        message = detail ?? STATUS_CODES[status] ?? 'Request rejected';
      } else if (status === 503) message = 'Service unavailable';
    } else if (error?.type === 'entity.parse.failed') {
      status = 400; message = 'Malformed JSON body';
    } else if (error?.type === 'entity.too.large') {
      status = 413; message = 'Request payload too large';
    } else if (error?.code === '23505') {
      status = 409; message = 'Resource already exists';
    } else if (error?.code === '23503') {
      status = 409; message = 'Referenced resource is unavailable';
    } else if (['23514', '22001', '22003', '22P02'].includes(error?.code ?? '')) {
      status = 400; message = 'Invalid resource data';
    } else if (['57014', '53300', '57P01', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT'].includes(error?.code ?? '')) {
      status = 503; message = 'Service unavailable';
    }
    if (status >= 500) {
      // Do not serialize exception.message, stack, connection configuration, SQL,
      // query parameters or the raw request body, even into application logs.
      this.logger.error(`Request failed with HTTP ${status}`);
    }
    response.status(status).json({ statusCode: status, message, error: STATUS_CODES[status] ?? 'Error' });
  }
}
