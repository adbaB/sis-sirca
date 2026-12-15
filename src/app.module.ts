import type { IncomingMessage } from 'node:http';
import { RedisModule } from '@nestjs-modules/ioredis';
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { ContextInterceptor } from './common/interceptors/context.interceptor';
import { GlobalExceptionFilter, TypeOrmExceptionFilter } from './common/filters';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { SentryModule } from '@sentry/nestjs/setup';
import * as Sentry from '@sentry/nestjs';
import { LoggerModule } from 'nestjs-pino';
import { getRequestId, getTraceId, getContextUser } from './common/context/request-context';
import { AdvisorsModule } from './advisors/advisors.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { AwsModule } from './aws/aws.module';
import { BillingModule } from './billing/billing.module';
import { ChatbotModule } from './chatbot/chatbot.module';
import config from './config/configurations';
import { EnvConfigModule } from './config/env-config.module';
import { ContractsModule } from './contracts/contracts.module';
import { DatabaseModule } from './database/database.module';
import { EmailModule } from './email/email.module';
import { ExchangeRateModule } from './exchange-rate/exchange-rate.module';
import { OcrModule } from './ocr/ocr.module';
import { PdfModule } from './pdf/pdf.module';
import { PermissionsModule } from './permissions/permissions.module';
import { PersonsModule } from './persons/persons.module';
import { PlansModule } from './plans/plans.module';
import { ReportsModule } from './reports/reports.module';
import { RolesModule } from './roles/roles.module';
import { StatisticsModule } from './statistics/statistics.module';
import { UsersModule } from './users/users.module';
import { PortfoliosModule } from './portfolios/portfolios.module';
import { SystemSettingsModule } from './system-settings/system-settings.module';
import { EventualitiesModule } from './eventualities/eventualities.module';
import { DoctorsModule } from './doctors/doctors.module';
import { Cie10Module } from './cie10/cie10.module';
import { InventoryModule } from './inventory/inventory.module';
import { NursingModule } from './nursing/nursing.module';
import { AuditLogsModule } from './audit-logs/audit-logs.module';
import { AuditLogInterceptor } from './audit-logs/interceptors/audit-log.interceptor';

interface RequestWithUser extends IncomingMessage {
  user?: { userId?: string; roleId?: string };
}

@Module({
  imports: [
    SentryModule.forRoot(),
    EnvConfigModule,
    DatabaseModule,
    AuthModule,
    UsersModule,
    RolesModule,
    PermissionsModule,
    AwsModule,
    EmailModule,
    ChatbotModule,
    PlansModule,
    PersonsModule,
    ContractsModule,
    BillingModule,
    ScheduleModule.forRoot(),
    EventEmitterModule.forRoot(),
    OcrModule,
    ExchangeRateModule,
    PdfModule,
    RedisModule.forRootAsync({
      imports: [],
      inject: [config.KEY],
      useFactory: (configService: ReturnType<typeof config>) => ({
        type: 'single',
        url: `redis://${configService.redis.password ? `:${configService.redis.password}@` : ''}${configService.redis.host}:${configService.redis.port}`,
      }),
    }),
    AdvisorsModule,
    StatisticsModule,
    ReportsModule,
    PortfoliosModule,
    SystemSettingsModule,
    EventualitiesModule,
    DoctorsModule,
    Cie10Module,
    InventoryModule,
    NursingModule,
    AuditLogsModule,
    LoggerModule.forRootAsync({
      inject: [config.KEY],
      useFactory: (configService: ReturnType<typeof config>) => {
        const isProduction = configService.env === 'production';
        return {
          pinoHttp: {
            level: isProduction ? 'info' : 'debug',
            transport: isProduction
              ? undefined
              : {
                  target: 'pino-pretty',
                  options: {
                    colorize: true,
                    singleLine: true,
                    translateTime: 'SYS:yyyy-mm-dd HH:MM:ss.l',
                  },
                },
            autoLogging: {
              ignore: (req) => {
                // Ignora healthchecks y métodos de solo lectura en producción
                if (req.url === '/health' || req.url === '/api/health') return true;
                if (isProduction && req.method === 'GET') return true;
                return false;
              },
            },
            genReqId: (req: IncomingMessage) => {
              const headerReqId = req.headers['x-request-id'] || req.headers['x-correlation-id'];
              return (headerReqId as string) || req.id;
            },
            customProps: (req: RequestWithUser) => {
              const alsTraceId = getTraceId();
              const activeSpan = Sentry.getActiveSpan();
              const spanJson = activeSpan ? Sentry.spanToJSON(activeSpan) : null;
              const traceId = alsTraceId || spanJson?.trace_id;
              const user = getContextUser() || req.user;
              return {
                requestId: getRequestId() || req.id,
                traceId,
                spanId: spanJson?.span_id,
                userId: user?.userId,
                roleId: user?.roleId,
              };
            },
            redact: {
              paths: [
                'req.headers.authorization',
                'req.headers.cookie',
                'req.headers["x-api-key"]',
                'res.headers["set-cookie"]',
                '*.password',
                '*.token',
                '*.accessToken',
                '*.secret',
              ],
              censor: '[REDACTED]',
            },
          },
        };
      },
    }),
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
    {
      provide: APP_FILTER,
      useClass: TypeOrmExceptionFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ContextInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: AuditLogInterceptor,
    },
  ],
})
export class AppModule {}
