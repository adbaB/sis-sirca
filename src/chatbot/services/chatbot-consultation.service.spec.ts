import { ConfigType } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { ErrorCode } from '../../common/exceptions/error-codes.enum';
import config from '../../config/configurations';
import { BookingChannel } from '../../eventualities/enums/consultation-fairness.enum';
import { EventualityConsultationLifecycleService } from '../../eventualities/services/eventuality-consultation-lifecycle.service';
import { EventualityConsultationService } from '../../eventualities/services/eventuality-consultation.service';
import { Steps } from '../enums/steps.enum';
import { ChatbotConsultationService } from './chatbot-consultation.service';
import { ChatbotStateService } from './chatbot-state.service';
import { MetaWhatsappService } from './meta-whatsapp.service';

describe('ChatbotConsultationService', () => {
  let service: ChatbotConsultationService;
  let metaWhatsappService: MetaWhatsappService;
  let stateService: ChatbotStateService;
  let consultationService: EventualityConsultationService;
  let lifecycleService: EventualityConsultationLifecycleService;

  beforeEach(() => {
    const mockConfig = {
      meta: { consultationFlowId: 'cons-flow-123' },
    } as unknown as ConfigType<typeof config>;

    metaWhatsappService = {
      sendFlowMessage: vi.fn().mockResolvedValue('wamid.cons.1'),
      sendMessage: vi.fn().mockResolvedValue(undefined),
    } as unknown as MetaWhatsappService;

    stateService = {
      setState: vi.fn().mockResolvedValue(undefined),
      clearState: vi.fn().mockResolvedValue(undefined),
    } as unknown as ChatbotStateService;

    consultationService = {
      scheduleConsultation: vi.fn(),
    } as unknown as EventualityConsultationService;

    lifecycleService = {
      rescheduleConsultation: vi.fn(),
    } as unknown as EventualityConsultationLifecycleService;

    service = new ChatbotConsultationService(
      mockConfig,
      metaWhatsappService,
      stateService,
      consultationService,
      lifecycleService,
    );
  });

  it('initConsultationFlow envía el Meta Flow v7.3 de citas y guarda estado en Redis', async () => {
    await service.initConsultationFlow('584141234567');

    expect(metaWhatsappService.sendFlowMessage).toHaveBeenCalledWith(
      '584141234567',
      expect.stringContaining('agendar una nueva cita médica o reagendar'),
      expect.objectContaining({
        flowId: 'cons-flow-123',
        screen: 'SCREEN_CONSULTATION_IDENTIFICATION',
        data: { has_error: false, error_title: '', error_text: '' },
      }),
    );
    expect(stateService.setState).toHaveBeenCalledWith('584141234567', {
      step: Steps.AWAITING_CONSULTATION_FLOW_INTERACTION,
      flow_type: 'CONSULTATION',
      consultation_flow_message_id: 'wamid.cons.1',
    });
  });

  it('completeConsultationFromFlow agenda nueva consulta con bookingChannel WHATSAPP', async () => {
    vi.mocked(consultationService.scheduleConsultation).mockResolvedValue({
      id: 'evt-cons-1',
      claimNumber: '2026000900',
      admissionDate: new Date('2026-12-02T13:00:00Z'),
      clinicName: 'Consultorio Dr(a). Ana Suárez',
      person: { name: 'Carlos Ruiz' },
      doctor: { firstName: 'Ana', lastName: 'Suárez', specialty: 'Pediatría' },
    } as never);

    await service.completeConsultationFromFlow('584141234567', {
      flow_kind: 'consultation',
      flow_mode: 'book',
      contract_person_id: 'cp-1',
      person_id: 'p-1',
      doctor_id: 'doc-1',
      slot_iso: '2026-12-02T09:00:00-04:00',
      notes: '  Control pediátrico  ',
    });

    expect(consultationService.scheduleConsultation).toHaveBeenCalledWith({
      contractPersonId: 'cp-1',
      personId: 'p-1',
      doctorId: 'doc-1',
      scheduledAt: '2026-12-02T09:00:00-04:00',
      notes: 'Control pediátrico',
      bookingChannel: BookingChannel.WHATSAPP,
    });
    expect(stateService.clearState).toHaveBeenCalledWith('584141234567');
    expect(metaWhatsappService.sendMessage).toHaveBeenCalledWith(
      '584141234567',
      expect.stringContaining('2026000900'),
    );
  });

  it('completeConsultationFromFlow reagenda cita existente aplicando 24h, Fairness y anti-IDOR', async () => {
    vi.mocked(lifecycleService.rescheduleConsultation).mockResolvedValue({
      id: 'evt-cons-1',
      claimNumber: '2026000900',
      admissionDate: new Date('2026-12-18T14:00:00Z'),
      clinicName: 'Consultorio Dr(a). Ana Suárez',
      doctorId: 'doc-1',
      person: { name: 'Carlos Ruiz' },
      doctor: { firstName: 'Ana', lastName: 'Suárez', specialty: 'Pediatría' },
    } as never);

    await service.completeConsultationFromFlow('584141234567', {
      flow_kind: 'consultation',
      flow_mode: 'reschedule',
      eventuality_id: 'evt-cons-1',
      contract_person_id: 'cp-1',
      person_id: 'p-1',
      doctor_id: 'doc-1',
      slot_iso: '2026-12-18T10:00:00-04:00',
      notes: 'Cambio de horario',
    });

    expect(lifecycleService.rescheduleConsultation).toHaveBeenCalledWith(
      'evt-cons-1',
      { scheduledAt: '2026-12-18T10:00:00-04:00', notes: 'Cambio de horario' },
      undefined,
      {
        bookingChannel: BookingChannel.WHATSAPP,
        minHoursBefore: 24,
        enforceFairness: true,
        expectedContractPersonId: 'cp-1',
      },
    );
    expect(stateService.clearState).toHaveBeenCalledWith('584141234567');
    expect(metaWhatsappService.sendMessage).toHaveBeenCalledWith(
      '584141234567',
      expect.stringContaining('CITA MÉDICA REAGENDADA'),
    );
  });

  it('completeConsultationFromFlow formatea error de fairness/concurrencia incluyendo nextOpeningDate', async () => {
    vi.mocked(consultationService.scheduleConsultation).mockRejectedValue(
      new InvalidDomainOperationException(
        'Cupo reservado para prioridad baja hasta 48h antes.',
        ErrorCode.INVALID_DOMAIN_OPERATION,
        { nextOpeningDate: '2026-12-04' },
      ),
    );

    await service.completeConsultationFromFlow('584141234567', {
      flow_kind: 'consultation',
      contract_person_id: 'cp-1',
      person_id: 'p-1',
      doctor_id: 'doc-1',
      slot_iso: '2026-12-06T10:00:00-04:00',
    });

    expect(stateService.clearState).toHaveBeenCalledWith('584141234567');
    expect(metaWhatsappService.sendMessage).toHaveBeenCalledWith(
      '584141234567',
      expect.stringContaining('2026-12-04'),
    );
  });
});
