import { ExceptionFilter, Catch, ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { ErrorCodes } from '@startclaw/shared';

interface ExceptionResponseObject {
  message?: string | string[];
  error?: string;
  statusCode?: number;
}

interface ErrorItem {
  code: string;
  message: string;
  field?: string;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let errors: ErrorItem[] = [
      {
        code: ErrorCodes.INTERNAL.SERVER_ERROR,
        message: 'An unexpected error occurred',
      },
    ];

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'string') {
        errors = [{ code: this.mapStatusToCode(status), message: exceptionResponse }];
      } else {
        const responseObj = exceptionResponse as ExceptionResponseObject;
        const messages = Array.isArray(responseObj.message)
          ? responseObj.message
          : [responseObj.message ?? exception.message];

        errors = messages.map((msg) => ({
          code: this.mapStatusToCode(status),
          message: msg,
        }));
      }
    }

    response.status(status).json({ errors });
  }

  private mapStatusToCode(status: number): string {
    switch (status) {
      case HttpStatus.UNAUTHORIZED:
        return ErrorCodes.AUTH.UNAUTHORIZED;
      case HttpStatus.FORBIDDEN:
        return ErrorCodes.AUTH.FORBIDDEN;
      case HttpStatus.BAD_REQUEST:
        return ErrorCodes.VALIDATION.INVALID_INPUT;
      default:
        return ErrorCodes.INTERNAL.SERVER_ERROR;
    }
  }
}
