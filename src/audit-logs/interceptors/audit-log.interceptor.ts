import {
  CallHandler,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { Observable, catchError, tap, throwError } from 'rxjs';
import { getAuditMetadata, getRequestId } from '../../common/context/request-context';
import {
  DomainException,
  EntityAlreadyExistsException,
  EntityNotFoundException,
  ExternalServiceException,
  UnauthorizedDomainException,
} from '../../common/exceptions';
import { resolveAuditEndpoint } from '../catalog/audit-catalog.registry';
import { AUDIT_ACTION_KEY, AUDIT_EXCLUDE_KEY } from '../decorators/audit-action.decorator';
import {
  extractClientIp,
  extractUserAgent,
  sanitizeHttpPath,
} from '../helpers/audit-client-info.helper';
import { summarizeUploadedFile } from '../helpers/audit-sanitizer.helper';
import { AUDIT_MODULES, type AuditEndpointDefinition } from '../interfaces/audit-log.interface';
import { AuditWriterService } from '../services/audit-writer.service';

interface RequestWithContext extends Request {
  user?: { userId?: string; roleId?: string };
  file?: Express.Multer.File;
}

@Injectable()
export class AuditLogInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly auditWriter: AuditWriterService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const handler = context.getHandler();
    const controllerClass = context.getClass();
    const isExcluded = this.reflector.getAllAndOverride<boolean>(AUDIT_EXCLUDE_KEY, [
      handler,
      controllerClass,
    ]);
    if (isExcluded) {
      return next.handle();
    }

    const req = context.switchToHttp().getRequest<RequestWithContext>();
    const res = context.switchToHttp().getResponse<Response>();
    const decoratorDef = this.reflector.getAllAndOverride<AuditEndpointDefinition | undefined>(
      AUDIT_ACTION_KEY,
      [handler, controllerClass],
    );
    const definition =
      decoratorDef ?? resolveAuditEndpoint(controllerClass.name, handler.name, req.method);

    if (!definition) {
      return next.handle();
    }

    const startTime = Date.now();
    const requestId = getRequestId() ?? null;
    const ipAddress = extractClientIp(req.headers, req.ip);
    const userAgent = extractUserAgent(req.headers);
    const httpPath = sanitizeHttpPath(req.originalUrl);
    const params = { ...(req.params ?? {}) } as Record<string, unknown>;
    const rawBody = this.extractSafeBody(req.body);
    const fileMeta = summarizeUploadedFile(req.file);
    const initialUserId = req.user?.userId ?? null;

    return next.handle().pipe(
      tap((responseBody) => {
        const safeResBody = this.extractSafeResponse(responseBody);
        const resolvedUserId =
          initialUserId ?? this.extractUserIdFromLoginResponse(definition, safeResBody);

        this.auditWriter.enqueueHttpAudit({
          definition,
          userId: resolvedUserId,
          fallbackEmail: this.extractFallbackEmail(rawBody),
          status: 'SUCCESS',
          httpMethod: req.method,
          httpPath,
          httpStatus: res?.statusCode || HttpStatus.OK,
          durationMs: Date.now() - startTime,
          ipAddress,
          userAgent,
          requestId,
          params,
          requestBody: rawBody,
          responseBody: safeResBody,
          alsMetadata: getAuditMetadata(),
          fileMetadata: fileMeta ? { ...fileMeta } : null,
        });
      }),
      catchError((err: unknown) => {
        const isLogin = controllerClass.name === 'AuthController' && handler.name === 'login';
        const effectiveDefinition: AuditEndpointDefinition = isLogin
          ? {
              module: AUDIT_MODULES.AUTH,
              action: 'AUTH_LOGIN_FAILED',
              label: 'Intento fallido de inicio de sesión',
              entityType: 'Session',
            }
          : definition;

        this.auditWriter.enqueueHttpAudit({
          definition: effectiveDefinition,
          userId: initialUserId,
          fallbackEmail: this.extractFallbackEmail(rawBody),
          status: 'FAILURE',
          httpMethod: req.method,
          httpPath,
          httpStatus: this.resolveErrorStatus(err),
          durationMs: Date.now() - startTime,
          ipAddress,
          userAgent,
          requestId,
          params,
          requestBody: rawBody,
          alsMetadata: getAuditMetadata(),
          fileMetadata: fileMeta ? { ...fileMeta } : null,
          errorMessage: this.extractErrorMessage(err),
        });

        return throwError(() => err);
      }),
    );
  }

  private extractSafeBody(body: unknown): unknown {
    if (!body || typeof body !== 'object' || Buffer.isBuffer(body)) return undefined;
    return body;
  }

  private extractSafeResponse(responseBody: unknown): unknown {
    if (
      !responseBody ||
      typeof responseBody !== 'object' ||
      Buffer.isBuffer(responseBody) ||
      responseBody instanceof StreamableFile
    ) {
      return undefined;
    }
    return responseBody;
  }

  private extractUserIdFromLoginResponse(
    definition: AuditEndpointDefinition,
    responseBody: unknown,
  ): string | null {
    if (definition.action !== 'AUTH_LOGIN' || !responseBody || typeof responseBody !== 'object') {
      return null;
    }
    const userObj = (responseBody as Record<string, unknown>)['user'];
    if (userObj && typeof userObj === 'object') {
      const id = (userObj as Record<string, unknown>)['id'];
      return typeof id === 'string' ? id : null;
    }
    return null;
  }

  private extractFallbackEmail(body: unknown): string | null {
    if (!body || typeof body !== 'object') return null;
    const email = (body as Record<string, unknown>)['email'];
    return typeof email === 'string' && email.trim() ? email.trim().toLowerCase() : null;
  }

  private resolveErrorStatus(err: unknown): number {
    if (err instanceof HttpException) return err.getStatus();
    if (err instanceof EntityNotFoundException) return HttpStatus.NOT_FOUND;
    if (err instanceof EntityAlreadyExistsException) return HttpStatus.CONFLICT;
    if (err instanceof UnauthorizedDomainException) return HttpStatus.UNAUTHORIZED;
    if (err instanceof ExternalServiceException) return HttpStatus.BAD_GATEWAY;
    if (err instanceof DomainException) return HttpStatus.BAD_REQUEST;
    return HttpStatus.INTERNAL_SERVER_ERROR;
  }

  private extractErrorMessage(err: unknown): string {
    if (err instanceof HttpException) {
      const res = err.getResponse();
      if (typeof res === 'string') return res;
      if (res && typeof res === 'object') {
        const msg = (res as Record<string, unknown>)['message'];
        if (typeof msg === 'string') return msg;
        if (Array.isArray(msg) && typeof msg[0] === 'string') return msg[0];
      }
      return err.message;
    }
    if (err instanceof Error) return err.message;
    return 'Error inesperado';
  }
}
