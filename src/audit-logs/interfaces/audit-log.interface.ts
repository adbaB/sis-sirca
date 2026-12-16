export type AuditActorType = 'USER' | 'CHATBOT' | 'SYSTEM' | 'ANONYMOUS';

export type AuditStatus = 'SUCCESS' | 'FAILURE';

export const AUDIT_MODULES = {
  AUTH: 'AUTH',
  USERS: 'USERS',
  ROLES: 'ROLES',
  PERMISSIONS: 'PERMISSIONS',
  CONTRACTS: 'CONTRACTS',
  PERSONS: 'PERSONS',
  PLANS: 'PLANS',
  PORTFOLIOS: 'PORTFOLIOS',
  ADVISORS: 'ADVISORS',
  PAYMENTS: 'PAYMENTS',
  INVOICES: 'INVOICES',
  EVENTUALITIES: 'EVENTUALITIES',
  DOCTORS: 'DOCTORS',
  NURSING: 'NURSING',
  INVENTORY: 'INVENTORY',
  REPORTS: 'REPORTS',
  SETTINGS: 'SETTINGS',
  FILES: 'FILES',
  CHATBOT: 'CHATBOT',
} as const;

export type AuditModuleName = (typeof AUDIT_MODULES)[keyof typeof AUDIT_MODULES];

export interface ResolvedAuditActor {
  readonly actorType: AuditActorType;
  readonly actorUserId: string | null;
  readonly actorEmail: string | null;
  readonly actorDisplayName: string | null;
  readonly actorRole: string | null;
}

export interface AuditEndpointDefinition {
  readonly module: AuditModuleName;
  readonly action: string;
  readonly label: string;
  readonly entityType?: string;
  readonly entityIdParam?: string;
  readonly isClinical?: boolean;
}

export interface CreateAuditLogInput {
  readonly actor: ResolvedAuditActor;
  readonly module: AuditModuleName;
  readonly action: string;
  readonly actionLabel: string;
  readonly entityType: string | null;
  readonly entityId: string | null;
  readonly entityCode: string | null;
  readonly summary: string;
  readonly status: AuditStatus;
  readonly httpMethod: string | null;
  readonly httpPath: string | null;
  readonly httpStatus: number | null;
  readonly durationMs: number | null;
  readonly ipAddress: string | null;
  readonly userAgent: string | null;
  readonly requestId: string | null;
  readonly metadata: Record<string, unknown>;
}

export interface AuditRecordEventPayload {
  readonly actorType: AuditActorType;
  readonly actorUserId?: string | null;
  readonly actorEmail?: string | null;
  readonly actorDisplayName?: string | null;
  readonly actorRole?: string | null;
  readonly module: AuditModuleName;
  readonly action: string;
  readonly actionLabel: string;
  readonly entityType?: string | null;
  readonly entityId?: string | null;
  readonly entityCode?: string | null;
  readonly summary: string;
  readonly status?: AuditStatus;
  readonly metadata?: Record<string, unknown>;
}
