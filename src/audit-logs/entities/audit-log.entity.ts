import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { User } from '../../users/entities/user.entity';
import type {
  AuditActorType,
  AuditModuleName,
  AuditStatus,
} from '../interfaces/audit-log.interface';

@Entity('audit_logs')
@Index('IDX_audit_logs_created_at_id_desc', ['createdAt', 'id'])
@Index('IDX_audit_logs_module_created_at', ['module', 'createdAt'])
@Index('IDX_audit_logs_actor_user_id', ['actorUserId', 'createdAt'])
@Index('IDX_audit_logs_status_created_at', ['status', 'createdAt'])
@Check('CHK_audit_logs_actor_type', "\"actor_type\" IN ('USER', 'CHATBOT', 'SYSTEM', 'ANONYMOUS')")
@Check('CHK_audit_logs_status', "\"status\" IN ('SUCCESS', 'FAILURE')")
@Check('CHK_audit_logs_duration', '"duration_ms" IS NULL OR "duration_ms" >= 0')
@Check('CHK_audit_logs_metadata_obj', 'jsonb_typeof("metadata") = \'object\'')
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'text', name: 'actor_type', default: 'USER' })
  actorType: AuditActorType;

  @Column({ type: 'uuid', name: 'actor_user_id', nullable: true })
  actorUserId: string | null;

  @ManyToOne('User', { nullable: true, onDelete: 'SET NULL', onUpdate: 'NO ACTION' })
  @JoinColumn({ name: 'actor_user_id', foreignKeyConstraintName: 'FK_audit_logs_actor_user' })
  actorUser?: User | null;

  @Column({ type: 'text', name: 'actor_email', nullable: true })
  actorEmail: string | null;

  @Column({ type: 'text', name: 'actor_display_name', nullable: true })
  actorDisplayName: string | null;

  @Column({ type: 'text', name: 'actor_role', nullable: true })
  actorRole: string | null;

  @Column({ type: 'text', name: 'module' })
  module: AuditModuleName;

  @Column({ type: 'text', name: 'action' })
  action: string;

  @Column({ type: 'text', name: 'action_label' })
  actionLabel: string;

  @Column({ type: 'text', name: 'entity_type', nullable: true })
  entityType: string | null;

  @Column({ type: 'text', name: 'entity_id', nullable: true })
  entityId: string | null;

  @Column({ type: 'text', name: 'entity_code', nullable: true })
  entityCode: string | null;

  @Column({ type: 'text', name: 'summary' })
  summary: string;

  @Column({ type: 'text', name: 'status', default: 'SUCCESS' })
  status: AuditStatus;

  @Column({ type: 'text', name: 'http_method', nullable: true })
  httpMethod: string | null;

  @Column({ type: 'text', name: 'http_path', nullable: true })
  httpPath: string | null;

  @Column({ type: 'integer', name: 'http_status', nullable: true })
  httpStatus: number | null;

  @Column({ type: 'integer', name: 'duration_ms', nullable: true })
  durationMs: number | null;

  @Column({ type: 'text', name: 'ip_address', nullable: true })
  ipAddress: string | null;

  @Column({ type: 'text', name: 'user_agent', nullable: true })
  userAgent: string | null;

  @Column({ type: 'text', name: 'request_id', nullable: true })
  requestId: string | null;

  @Column({ type: 'jsonb', name: 'metadata', default: () => "'{}'::jsonb" })
  metadata: Record<string, unknown>;
}
