import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataSource, IsNull } from 'typeorm';
import { AwsService } from '../../aws/aws.service';
import {
  InvalidDomainOperationException,
  UnauthorizedDomainException,
} from '../../common/exceptions/domain-exceptions';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { ContractPersonExclusion } from '../../contracts/entities/contract-person-exclusion.entity';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { InventoryProductType } from '../../inventory/entities/inventory-product.entity';
import { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import { MedicalService } from '../../plans/entities/medical-service.entity';
import { PlanService } from '../../plans/entities/plan-service.entity';
import { User } from '../../users/entities/user.entity';
import { Eventuality, EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import { EventualityExtractionDetail } from '../entities/eventuality-extraction-detail.entity';
import { EventualityInterconsultation } from '../entities/eventuality-interconsultation.entity';
import {
  EventualityMedicalReport,
  MedicalReportExtractionStatus,
} from '../entities/eventuality-medical-report.entity';
import {
  EventualityServiceRequest,
  ServiceRequestStatus,
  ServiceRequestType,
} from '../entities/eventuality-service-request.entity';
import {
  EventualityTreatmentItem,
  TreatmentApplicationMode,
} from '../entities/eventuality-treatment-item.entity';
import { NursingOrdersCommandService } from '../../nursing/services/nursing-orders-command.service';
import { EventualityClinicalAttentionService } from './eventuality-clinical-attention.service';
import { EventualityOcrService } from './eventuality-ocr.service';

describe('EventualityClinicalAttentionService', () => {
  let service: EventualityClinicalAttentionService;
  let repos: Map<unknown, Record<string, ReturnType<typeof vi.fn>>>;
  let mockDataSource: Partial<DataSource>;
  let mockAwsService: Partial<AwsService>;
  let mockOcrService: Partial<EventualityOcrService>;
  let mockNursingOrdersCommandService: Partial<NursingOrdersCommandService>;

  beforeEach(() => {
    repos = new Map();
    const getRepo = (entity: unknown) => {
      if (!repos.has(entity)) {
        repos.set(entity, {
          findOne: vi.fn(),
          find: vi.fn().mockResolvedValue([]),
          count: vi.fn().mockResolvedValue(0),
          create: vi.fn((d: Record<string, unknown>) => ({ id: 'new-1', ...d })),
          save: vi.fn(async (d: Record<string, unknown>) => d),
          delete: vi.fn().mockResolvedValue({ affected: 0 }),
        });
      }
      return repos.get(entity)!;
    };

    const mockManager = { getRepository: vi.fn(getRepo) };
    mockDataSource = {
      manager: mockManager as unknown as DataSource['manager'],
      getRepository: mockManager.getRepository as unknown as DataSource['getRepository'],
      createQueryRunner: vi.fn().mockReturnValue({
        connect: vi.fn(),
        startTransaction: vi.fn(),
        commitTransaction: vi.fn(),
        rollbackTransaction: vi.fn(),
        release: vi.fn(),
        isTransactionActive: false,
        manager: mockManager,
      }),
    };

    mockAwsService = {
      uploadFile: vi.fn().mockResolvedValue('https://s3.amazonaws.com/report.pdf'),
    };

    mockOcrService = {
      extractMedicalReportData: vi.fn().mockResolvedValue({
        reportType: 'Informe',
        company: 'Clínica',
        doctorFullName: 'Dr. Prueba',
        doctorIdentityCard: 'V-123',
        doctorMs: '111',
        doctorComezu: '222',
        doctorSpecialty: 'Medicina',
        admissionDiagnosis: 'Dx1',
        medicalReport: 'Texto',
        dischargeDiagnosis: 'Dx2',
        reportDate: '2026-11-26',
        reportTime: '10:00',
      }),
    };

    mockNursingOrdersCommandService = {
      syncOrderFromConsultation: vi.fn().mockResolvedValue(null),
    };

    service = new EventualityClinicalAttentionService(
      mockDataSource as DataSource,
      mockAwsService as AwsService,
      mockOcrService as EventualityOcrService,
      mockNursingOrdersCommandService as NursingOrdersCommandService,
    );
  });

  it('saveApsConsultation replaces only PENDING service requests, preserves CONVERTED, and avoids duplicates', async () => {
    const evt = {
      id: 'evt-aps-1',
      type: EventualityType.APS,
      status: EventualityStatus.DOCTOR_QUEUE,
      personId: 'person-1',
      contractPersonId: 'cp-1',
      doctorId: 'doc-1',
    } as Eventuality;

    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue(evt),
      save: vi.fn(async (d) => d),
    });
    repos.set(User, {
      findOne: vi.fn().mockResolvedValue({
        id: 'user-doc',
        doctorId: 'doc-1',
        doctor: { isMedicalAuditor: false },
        role: { permissions: [{ name: 'attend:aps' }] },
      }),
    });
    repos.set(Doctor, {
      findOne: vi.fn().mockResolvedValue({ id: 'doc-1', firstName: 'A', lastName: 'B' }),
    });
    repos.set(EventualityMedicalReport, {
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((d) => d),
      save: vi.fn(async (d) => d),
    });
    repos.set(EventualityTreatmentItem, { delete: vi.fn() });

    const srDelete = vi.fn().mockResolvedValue({ affected: 1 });
    const srSave = vi.fn(async (d) => d);
    repos.set(MedicalService, {
      find: vi.fn().mockResolvedValue([{ id: 'srv-eco', name: 'Eco Abdominal', isActive: true }]),
    });
    repos.set(EventualityServiceRequest, {
      find: vi.fn().mockResolvedValue([
        {
          id: 'sr-conv-1',
          status: ServiceRequestStatus.CONVERTED,
          requestType: ServiceRequestType.LABORATORY,
          medicalServiceId: 'srv-lab',
          serviceName: 'Perfil 20',
        },
        {
          id: 'sr-pend-old',
          status: ServiceRequestStatus.PENDING,
          requestType: ServiceRequestType.IMAGING,
          serviceName: 'Rx vieja',
        },
      ]),
      delete: srDelete,
      create: vi.fn((d) => d),
      save: srSave,
    });

    await service.saveApsConsultation(
      'evt-aps-1',
      {
        serviceRequests: [
          {
            id: 'sr-conv-1',
            requestType: ServiceRequestType.LABORATORY,
            medicalServiceId: 'srv-lab',
            serviceName: 'Perfil 20',
          },
          {
            requestType: ServiceRequestType.SPECIAL_STUDY,
            medicalServiceId: 'srv-eco',
            serviceName: 'Eco Abdominal',
          },
        ],
      },
      'user-doc',
    );

    expect(srDelete).toHaveBeenCalledWith({
      eventualityId: 'evt-aps-1',
      status: ServiceRequestStatus.PENDING,
      interconsultationId: IsNull(),
    });
    expect(srSave).toHaveBeenCalledWith([
      expect.objectContaining({
        serviceName: 'Eco Abdominal',
        status: ServiceRequestStatus.PENDING,
      }),
    ]);
  });

  it('sets reportType dynamically for CONSULTATION vs APS on completeConsultation', async () => {
    const setupForType = (type: EventualityType) => {
      repos.set(Eventuality, {
        findOne: vi.fn().mockResolvedValue({
          id: `evt-${type}`,
          type,
          status:
            type === EventualityType.CONSULTATION
              ? EventualityStatus.SCHEDULED
              : EventualityStatus.DOCTOR_QUEUE,
          personId: 'person-1',
          contractPersonId: 'cp-1',
          doctorId: 'doc-1',
        }),
        save: vi.fn(async (d) => d),
      });
      repos.set(User, {
        findOne: vi.fn().mockResolvedValue({
          id: 'user-doc',
          doctorId: 'doc-1',
          doctor: { isMedicalAuditor: false },
          role: { permissions: [{ name: 'attend:consultations' }, { name: 'attend:aps' }] },
        }),
      });
      repos.set(Doctor, {
        findOne: vi.fn().mockResolvedValue({ id: 'doc-1', firstName: 'Ana', lastName: 'Roa' }),
      });
      const reportSave = vi.fn(async (d) => d);
      repos.set(EventualityMedicalReport, {
        findOne: vi.fn().mockResolvedValue(null),
        create: vi.fn((d) => d),
        save: reportSave,
      });
      return reportSave;
    };

    const reportSaveConsult = setupForType(EventualityType.CONSULTATION);
    await service.saveApsConsultation(
      'evt-CONSULTATION',
      { completeConsultation: true },
      'user-doc',
    );
    expect(reportSaveConsult).toHaveBeenCalledWith(
      expect.objectContaining({
        reportType: 'INFORME DE CONSULTA MÉDICA ESPECIALIZADA',
        status: MedicalReportExtractionStatus.EXTRACTED,
      }),
    );

    const reportSaveAps = setupForType(EventualityType.APS);
    await service.saveApsConsultation('evt-APS', { completeConsultation: true }, 'user-doc');
    expect(reportSaveAps).toHaveBeenCalledWith(
      expect.objectContaining({
        reportType: 'INFORME DE ATENCIÓN PRIMARIA EN SALUD (APS)',
      }),
    );
  });

  it('enforces Medico Consultas ownership on saveApsConsultation and uploadMedicalReport', async () => {
    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue({
        id: 'evt-other',
        type: EventualityType.CONSULTATION,
        status: EventualityStatus.SCHEDULED,
        doctorId: 'doc-2',
      }),
    });
    repos.set(User, {
      findOne: vi.fn().mockResolvedValue({
        id: 'user-consultas',
        doctorId: 'doc-1',
        doctor: { isMedicalAuditor: false },
        role: { permissions: [{ name: 'attend:consultations' }] },
      }),
    });

    await expect(service.saveApsConsultation('evt-other', {}, 'user-consultas')).rejects.toThrow(
      UnauthorizedDomainException,
    );

    await expect(
      service.uploadMedicalReport(
        'evt-other',
        { medicalReportNotes: 'nota' },
        undefined,
        'user-consultas',
      ),
    ).rejects.toThrow(UnauthorizedDomainException);
  });

  it('uploadMedicalReport transitions SCHEDULED STUDY to WAITING_INVOICE or UNDER_ADMIN_REVIEW and saves serviceRequests', async () => {
    const evt = {
      id: 'evt-study-1',
      type: EventualityType.STUDY,
      status: EventualityStatus.SCHEDULED,
      personId: 'person-1',
      contractPersonId: 'cp-1',
      doctorId: 'doc-1',
    } as Eventuality;

    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue(evt),
      save: vi.fn(async (d) => d),
    });
    repos.set(EventualityExtractionDetail, { count: vi.fn().mockResolvedValue(1) });
    repos.set(EventualityMedicalReport, {
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((d) => d),
      save: vi.fn(async (d) => d),
    });
    const srSave = vi.fn(async (d) => d);
    repos.set(EventualityServiceRequest, {
      find: vi.fn().mockResolvedValue([]),
      delete: vi.fn().mockResolvedValue({ affected: 0 }),
      create: vi.fn((d) => d),
      save: srSave,
    });

    const res = await service.uploadMedicalReport(
      'evt-study-1',
      {
        serviceRequests: [
          {
            requestType: ServiceRequestType.CONSULTATION,
            serviceName: 'Cardiología',
          },
        ],
      },
      {
        buffer: Buffer.from('pdf'),
        originalname: 'study.pdf',
        mimetype: 'application/pdf',
      } as Express.Multer.File,
    );

    expect(res.status).toBe(EventualityStatus.UNDER_ADMIN_REVIEW);
    expect(vi.mocked(mockAwsService.uploadFile!).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(mockDataSource.createQueryRunner!).mock.invocationCallOrder[0],
    );
    expect(srSave).toHaveBeenCalledWith([
      expect.objectContaining({
        serviceName: 'Cardiología',
        status: ServiceRequestStatus.PENDING,
      }),
    ]);

    // Case with 0 extraction details -> WAITING_INVOICE
    evt.status = EventualityStatus.SCHEDULED;
    repos.set(EventualityExtractionDetail, { count: vi.fn().mockResolvedValue(0) });
    const res2 = await service.uploadMedicalReport('evt-study-1', {
      medicalReportUrl: 'https://s3/r.pdf',
    });
    expect(res2.status).toBe(EventualityStatus.WAITING_INVOICE);
  });

  it('rejects uploadMedicalReport on CLOSED eventuality', async () => {
    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue({ id: 'evt-closed', status: EventualityStatus.CLOSED }),
    });
    await expect(service.uploadMedicalReport('evt-closed', {})).rejects.toThrow(
      InvalidDomainOperationException,
    );
  });

  it('updateMedicalReportData sets EDITED status and enforces ownership', async () => {
    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue({
        id: 'evt-1',
        type: EventualityType.CONSULTATION,
        doctorId: 'doc-1',
      }),
    });
    repos.set(User, {
      findOne: vi.fn().mockResolvedValue({
        id: 'user-doc',
        doctorId: 'doc-1',
        doctor: { isMedicalAuditor: false },
        role: { permissions: [{ name: 'attend:consultations' }] },
      }),
    });
    repos.set(EventualityMedicalReport, {
      findOne: vi.fn().mockResolvedValue({
        id: 'emr-1',
        eventualityId: 'evt-1',
        status: MedicalReportExtractionStatus.EXTRACTED,
      }),
      save: vi.fn(async (d) => d),
    });

    const updated = await service.updateMedicalReportData(
      'evt-1',
      { dischargeDiagnosis: 'Controlado' },
      'user-doc',
    );
    expect(updated.status).toBe(MedicalReportExtractionStatus.EDITED);
    expect(updated.dischargeDiagnosis).toBe('Controlado');
  });

  it('extractMedicalReportInBackground marks report FAILED when OCR throws', async () => {
    const savedReports: Array<{
      status: MedicalReportExtractionStatus;
      errorMessage?: string | null;
    }> = [];
    repos.set(EventualityMedicalReport, {
      findOne: vi.fn().mockResolvedValue({
        id: 'emr-1',
        eventualityId: 'evt-1',
        status: MedicalReportExtractionStatus.PROCESSING,
      }),
      save: vi.fn(async (d) => {
        savedReports.push(d);
        return d;
      }),
    });
    vi.mocked(mockOcrService.extractMedicalReportData!).mockRejectedValueOnce(
      new Error('OCR timeout'),
    );

    await service.extractMedicalReportInBackground('evt-1', Buffer.from('x'), 'application/pdf');
    expect(savedReports[0].status).toBe(MedicalReportExtractionStatus.FAILED);
    expect(savedReports[0].errorMessage).toContain('OCR timeout');
  });

  it('saveApsConsultation persists inventoryVariantId, applicationMode, and quantityRequested on EventualityTreatmentItem', async () => {
    const evt = {
      id: 'evt-aps-trt',
      type: EventualityType.APS,
      status: EventualityStatus.DOCTOR_QUEUE,
      personId: 'person-1',
      contractPersonId: 'cp-1',
      doctorId: 'doc-1',
    } as Eventuality;

    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue(evt),
      save: vi.fn(async (d) => d),
    });
    repos.set(User, {
      findOne: vi.fn().mockResolvedValue({
        id: 'user-doc',
        doctorId: 'doc-1',
        doctor: { isMedicalAuditor: false },
        role: { permissions: [{ name: 'attend:aps' }] },
      }),
    });
    repos.set(Doctor, {
      findOne: vi.fn().mockResolvedValue({ id: 'doc-1', firstName: 'Ana', lastName: 'Roa' }),
    });
    repos.set(EventualityMedicalReport, {
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((d) => d),
      save: vi.fn(async (d) => d),
    });
    const treatmentSave = vi.fn(async (d) => d);
    repos.set(InventoryProductVariant, {
      find: vi.fn().mockResolvedValue([
        {
          id: 'var-cef-1',
          isActive: true,
          concentration: '1g',
          presentation: 'Ampolla',
          administrationRoute: 'Endovenosa',
          product: {
            name: 'Ceftriaxona',
            productType: InventoryProductType.MEDICAMENTO,
          },
        },
      ]),
    });
    repos.set(EventualityTreatmentItem, {
      delete: vi.fn().mockResolvedValue({ affected: 0 }),
      create: vi.fn((d) => d),
      save: treatmentSave,
      find: vi.fn().mockResolvedValue([
        {
          id: 'ti-1',
          medicationName: 'Ceftriaxona 1g',
          inventoryVariantId: 'var-cef-1',
          applicationMode: TreatmentApplicationMode.NURSING_ORDER,
          quantityRequested: 1,
        },
      ]),
    });

    await service.saveApsConsultation(
      'evt-aps-trt',
      {
        treatmentItems: [
          {
            medicationName: 'Ceftriaxona 1g',
            dosage: '1g',
            frequency: 'Dosis única',
            duration: '1 día',
            administrationRoute: 'Endovenosa',
            inventoryVariantId: 'var-cef-1',
            applicationMode: TreatmentApplicationMode.NURSING_ORDER,
            quantityRequested: 1,
          },
        ],
      },
      'user-doc',
    );

    expect(treatmentSave).toHaveBeenCalledWith([
      expect.objectContaining({
        medicationName: 'Ceftriaxona 1g',
        inventoryVariantId: 'var-cef-1',
        applicationMode: TreatmentApplicationMode.NURSING_ORDER,
        quantityRequested: 1,
      }),
    ]);
    expect(mockNursingOrdersCommandService.syncOrderFromConsultation).toHaveBeenCalledWith(
      expect.anything(),
      evt,
      expect.any(Array),
      undefined,
      'doc-1',
      'user-doc',
    );
  });

  it('saveApsConsultation with completeConsultation assigns doctor.defaultMedicalServiceId only when COVERED and closes without blocking otherwise', async () => {
    const setupApsClose = (planService: unknown) => {
      const evt = {
        id: 'evt-aps-close',
        type: EventualityType.APS,
        status: EventualityStatus.DOCTOR_QUEUE,
        personId: 'person-1',
        contractPersonId: 'cp-1',
        doctorId: 'doc-1',
        medicalServiceId: null,
      } as Eventuality;

      repos.set(Eventuality, {
        findOne: vi.fn().mockResolvedValue(evt),
        save: vi.fn(async (d) => d),
      });
      repos.set(User, {
        findOne: vi.fn().mockResolvedValue({
          id: 'user-doc',
          doctorId: 'doc-1',
          doctor: { isMedicalAuditor: false },
          role: { permissions: [{ name: 'attend:aps' }] },
        }),
      });
      repos.set(Doctor, {
        findOne: vi.fn().mockResolvedValue({
          id: 'doc-1',
          firstName: 'Ana',
          lastName: 'Roa',
          defaultMedicalServiceId: 'srv-aps-default',
        }),
      });
      repos.set(EventualityMedicalReport, {
        findOne: vi.fn().mockResolvedValue(null),
        create: vi.fn((d) => d),
        save: vi.fn(async (d) => d),
      });
      repos.set(ContractPerson, {
        findOne: vi.fn().mockResolvedValue({
          id: 'cp-1',
          affiliationDate: new Date('2025-01-01'),
          plan: { id: 'plan-1', name: 'Oro' },
          contract: { id: 'c-1', affiliationDate: new Date('2025-01-01') },
        }),
      });
      repos.set(MedicalService, {
        findOne: vi.fn().mockResolvedValue({
          id: 'srv-aps-default',
          name: 'Consulta APS',
          categoryId: 'cat-1',
        }),
      });
      repos.set(PlanService, { findOne: vi.fn().mockResolvedValue(planService) });
      repos.set(ContractPersonExclusion, { find: vi.fn().mockResolvedValue([]) });
      return evt;
    };

    const evtCovered = setupApsClose({ waitingPeriodDays: 0 });
    await service.saveApsConsultation('evt-aps-close', { completeConsultation: true }, 'user-doc');
    expect(evtCovered.status).toBe(EventualityStatus.WAITING_INVOICE);
    expect(evtCovered.medicalServiceId).toBe('srv-aps-default');

    const evtOutOfPlan = setupApsClose(null);
    await service.saveApsConsultation('evt-aps-close', { completeConsultation: true }, 'user-doc');
    expect(evtOutOfPlan.status).toBe(EventualityStatus.WAITING_INVOICE);
    expect(evtOutOfPlan.medicalServiceId).toBeNull();
  });

  it('saveApsConsultation rejects APS service request without medicalServiceId and keeps CLINIC_PROCESS when interconsultation is assigned', async () => {
    const evt = {
      id: 'evt-aps-ic',
      type: EventualityType.APS,
      status: EventualityStatus.DOCTOR_QUEUE,
      personId: 'person-1',
      contractPersonId: 'cp-1',
      doctorId: 'doc-1',
    } as Eventuality;

    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue(evt),
      save: vi.fn(async (d) => d),
    });
    repos.set(User, {
      findOne: vi.fn().mockResolvedValue({
        id: 'user-doc',
        doctorId: 'doc-1',
        doctor: { isMedicalAuditor: false },
        role: { permissions: [{ name: 'attend:aps' }] },
      }),
    });
    repos.set(Doctor, {
      findOne: vi.fn().mockResolvedValue({ id: 'doc-1', firstName: 'Ana', lastName: 'Roa' }),
      find: vi.fn().mockResolvedValue([
        {
          id: 'doc-2',
          firstName: 'Carlos',
          lastName: 'Pérez',
          isActive: true,
          isMedicalAuditor: false,
        },
      ]),
    });
    repos.set(EventualityMedicalReport, {
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((d) => d),
      save: vi.fn(async (d) => d),
    });
    repos.set(MedicalService, {
      find: vi
        .fn()
        .mockResolvedValue([
          { id: 'srv-ic', name: 'Interconsulta Medicina Interna', isActive: true },
        ]),
    });

    await expect(
      service.saveApsConsultation(
        'evt-aps-ic',
        {
          serviceRequests: [
            {
              requestType: ServiceRequestType.LABORATORY,
              serviceName: 'Texto libre',
            },
          ],
        },
        'user-doc',
      ),
    ).rejects.toThrow(InvalidDomainOperationException);

    const srSave = vi.fn(async (rows) =>
      rows.map((r: Record<string, unknown>, idx: number) => ({ id: `sr-${idx + 1}`, ...r })),
    );
    repos.set(EventualityServiceRequest, {
      find: vi.fn().mockResolvedValue([]),
      delete: vi.fn().mockResolvedValue({ affected: 0 }),
      create: vi.fn((d) => d),
      save: srSave,
    });
    const icSave = vi.fn(async (d) => d);
    repos.set(EventualityInterconsultation, {
      find: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: 'ic-1', status: 'PENDING' }]),
      create: vi.fn((d) => ({ id: 'ic-1', ...d })),
      save: icSave,
    });

    const saved = await service.saveApsConsultation(
      'evt-aps-ic',
      {
        completeConsultation: true,
        serviceRequests: [
          {
            requestType: ServiceRequestType.CONSULTATION,
            medicalServiceId: 'srv-ic',
            serviceName: 'Interconsulta Medicina Interna',
            assignedDoctorId: 'doc-2',
            clinicalJustification: 'Evaluación por hipertensión refractaria',
          },
        ],
      },
      'user-doc',
    );

    expect(icSave).toHaveBeenCalledWith(
      expect.objectContaining({
        assignedDoctorId: 'doc-2',
        reason: 'Evaluación por hipertensión refractaria',
      }),
    );
    expect(saved.status).toBe(EventualityStatus.CLINIC_PROCESS);
  });
});
