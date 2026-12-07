import { ConfigType } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { ErrorCode } from '../../common/exceptions/error-codes.enum';
import config from '../../config/configurations';
import { BookingChannel } from '../../eventualities/enums/consultation-fairness.enum';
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

    service = new ChatbotConsultationService(
      mockConfig,
      metaWhatsappService,
      stateService,
      consultationService,
    );
  });

  it('initConsultationFlow envía el Meta Flow de consultas y guarda estado en Redis', async () => {
    await service.initConsultationFlow('584141234567');

    expect(metaWhatsappService.sendFlowMessage).toHaveBeenCalledWith(
      '584141234567',
      expect.stringContaining('elegir el afiliado, médico y horario de tu consulta'),
      expect.objectContaining({
        flowId: 'cons-flow-123',
        screen: 'SCREEN_CONSULTATION_IDENTIFICATION',
      }),
    );
    expect(stateService.setState).toHaveBeenCalledWith('584141234567', {
      step: Steps.AWAITING_CONSULTATION_FLOW_INTERACTION,
      flow_type: 'CONSULTATION',
      consultation_flow_message_id: 'wamid.cons.1',
    });
  });

  it('completeConsultationFromFlow fuerza bookingChannel WHATSAPP sin override y envía confirmación', async () => {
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
    const callArg = vi.mocked(consultationService.scheduleConsultation).mock.calls[0][0];
    expect(callArg.overrideFairness).toBeUndefined();
    expect(stateService.clearState).toHaveBeenCalledWith('584141234567');
    expect(metaWhatsappService.sendMessage).toHaveBeenCalledWith(
      '584141234567',
      expect.stringContaining('2026000900'),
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
