import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity';
import { AuditLogsController } from './controllers/audit-logs.controller';
import { AuditLog } from './entities/audit-log.entity';
import { AuditLogInterceptor } from './interceptors/audit-log.interceptor';
import { AuditEventListener } from './listeners/audit-event.listener';
import { ChatbotPaymentAuditListener } from './listeners/chatbot-payment-audit.listener';
import { AuditActorResolverService } from './services/audit-actor-resolver.service';
import { AuditLogsQueryService } from './services/audit-logs-query.service';
import { AuditWriterService } from './services/audit-writer.service';

@Module({
  imports: [TypeOrmModule.forFeature([AuditLog, User])],
  controllers: [AuditLogsController],
  providers: [
    AuditActorResolverService,
    AuditWriterService,
    AuditLogsQueryService,
    AuditLogInterceptor,
    AuditEventListener,
    ChatbotPaymentAuditListener,
  ],
  exports: [AuditWriterService, AuditLogInterceptor],
})
export class AuditLogsModule {}
