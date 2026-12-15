import { Test, TestingModule } from '@nestjs/testing';
import { getRedisConnectionToken } from '@nestjs-modules/ioredis';
import axios from 'axios';
import { AwsService } from '../../aws/aws.service';
import { EmailService } from '../../email/email.service';
import { ChatbotService } from './chatbot.service';
import { EventualitiesService } from '../../eventualities/services/eventualities.service';
import { EventualityConsultationLifecycleService } from '../../eventualities/services/eventuality-consultation-lifecycle.service';
import { EventualityConsultationService } from '../../eventualities/services/eventuality-consultation.service';
import { BookingChannel } from '../../eventualities/enums/consultation-fairness.enum';
import { ChatbotConsultationService } from './chatbot-consultation.service';
import { OcrService } from '../../ocr/ocr.service';
import { InvoiceService } from '../../billing/invoices/services/invoice.service';
import { PersonsService } from '../../persons/services/persons.service';
import config from '../../config/configurations';
import { DataSource } from 'typeorm';
import { MetaWhatsappService } from './meta-whatsapp.service';
import { ChatbotPaymentService } from './chatbot-payment.service';
import { ChatbotAnalyticsService } from './chatbot-analytics.service';
import { ChatbotStateService } from './chatbot-state.service';
import { AwaitingCaptureStep } from '../steps/stepsImp/AwaitingCapture.step';
import { AwaitingConfirmationStep } from '../steps/stepsImp/AwaitingConfirmation.step';
import { AwaitingDocInfoManualStep } from '../steps/stepsImp/AwaitingDocInfoManual.step';
import { AwaitingFlowInteractionStep } from '../steps/stepsImp/AwaitingFlowInteraction.step';
import { AwaitingInvoiceSelectionManualStep } from '../steps/stepsImp/AwaitingInvoiceSelectionManual.step';
import { AwaitingManualInputStep } from '../steps/stepsImp/AwaitingManualInput.step';
import { AwaitingPaymentMethodManualStep } from '../steps/stepsImp/AwaitingPaymentMethodManual.step';
import { IStepHandler } from '../steps/step-handler.interface';

vi.mock('axios');
const mockedAxios = vi.mocked(axios);

describe('ChatbotService', () => {
  let service: ChatbotService;
  // let awsService: AwsService;
  // let emailService: EmailService;

  const mockAwsService = {
    uploadFile: jest.fn(),
  };

  const mockEmailService = {
    sendPaymentConfirmation: jest.fn(),
  };

  const mockOcrService = {
    extractReceiptData: jest.fn(),
  };

  const mockInvoiceService = {
    createPayment: jest.fn(),
    findPendingInvoicesByIdentityCard: jest.fn(),
    findInvoicesByIds: jest.fn(),
  };

  const mockPersonsService = {
    findByIdentityCard: jest.fn(),
  };

  const mockQueryRunner = {
    connect: jest.fn(),
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    rollbackTransaction: jest.fn(),
    release: jest.fn(),
  };

  const mockDataSource = {
    createQueryRunner: jest.fn().mockReturnValue(mockQueryRunner),
  };

  const mockEventualityConsultationService = {
    scheduleConsultation: jest.fn(),
  };

  const mockLifecycleService = {
    rescheduleConsultation: jest.fn(),
  };

  let mockRedisStore: Map<string, string>;
  let mockRedis: {
    get: jest.Mock;
    set: jest.Mock;
    del: jest.Mock;
  };

  beforeEach(async () => {
    mockRedisStore = new Map<string, string>();
    mockRedis = {
      get: jest.fn((key: string) => Promise.resolve(mockRedisStore.get(key) || null)),
      set: jest.fn((key: string, val: string) => {
        mockRedisStore.set(key, val);
        return Promise.resolve('OK');
      }),
      del: jest.fn((key: string) => {
        mockRedisStore.delete(key);
        return Promise.resolve(1);
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChatbotService,
        {
          provide: getRedisConnectionToken('default'),
          useValue: mockRedis,
        },
        {
          provide: config.KEY,
          useValue: {
            meta: {
              accessToken: 'token',
              phoneNumberId: 'phoneid',
              flowId: '123456789',
              consultationFlowId: '987654321',
              appSecret: 'mockAppSecret',
              flowPrivateKey: 'mockFlowPrivateKey',
              flowPassphrase: 'mockPassphrase',
              verifyToken: 'mockVerifyToken',
            },
          },
        },
        { provide: AwsService, useValue: mockAwsService },
        { provide: EmailService, useValue: mockEmailService },
        { provide: OcrService, useValue: mockOcrService },
        { provide: InvoiceService, useValue: mockInvoiceService },
        { provide: PersonsService, useValue: mockPersonsService },
        { provide: DataSource, useValue: mockDataSource },
        {
          provide: EventualitiesService,
          useValue: {
            approveEmergency: jest.fn(),
            rejectEmergency: jest.fn(),
          },
        },
        {
          provide: EventualityConsultationService,
          useValue: mockEventualityConsultationService,
        },
        {
          provide: EventualityConsultationLifecycleService,
          useValue: mockLifecycleService,
        },
        ChatbotConsultationService,
        MetaWhatsappService,
        { provide: ChatbotPaymentService, useValue: { processPaymentForInvoices: jest.fn() } },
        {
          provide: ChatbotAnalyticsService,
          useValue: { trackStep: jest.fn(), getSessionAnalytics: jest.fn() },
        },
        ChatbotStateService,
        AwaitingCaptureStep,
        AwaitingConfirmationStep,
        AwaitingDocInfoManualStep,
        AwaitingFlowInteractionStep,
        AwaitingInvoiceSelectionManualStep,
        AwaitingManualInputStep,
        AwaitingPaymentMethodManualStep,
        {
          provide: 'STEP_HANDLERS',
          useFactory: (...steps: IStepHandler[]) => steps,
          inject: [
            AwaitingCaptureStep,
            AwaitingConfirmationStep,
            AwaitingDocInfoManualStep,
            AwaitingFlowInteractionStep,
            AwaitingInvoiceSelectionManualStep,
            AwaitingManualInputStep,
            AwaitingPaymentMethodManualStep,
          ],
        },
      ],
    }).compile();

    service = module.get<ChatbotService>(ChatbotService);
    // awsService = module.get<AwsService>(AwsService);
    // emailService = module.get<EmailService>(EmailService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('handleIncomingMessage', () => {
    beforeEach(() => {
      mockedAxios.post.mockResolvedValue({});
    });

    const createMetaMessage = (from: string, text: string) => ({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    from,
                    text: { body: text },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const createMetaMediaMessage = (from: string, mediaId: string, mimeType: string) => ({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    from,
                    image: { id: mediaId, mime_type: mimeType },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const createNfmReplyMessage = (from: string, responseJson: string) => ({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    from,
                    interactive: {
                      type: 'nfm_reply',
                      nfm_reply: {
                        response_json: responseJson,
                        body: '',
                        name: 'flow',
                      },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    it('should initialize conversation with main menu buttons', async () => {
      await service.handleIncomingMessage(createMetaMessage('123', 'hola'));

      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          to: '123',
          type: 'interactive',
          interactive: expect.objectContaining({
            type: 'button',
            body: expect.objectContaining({
              text: expect.stringContaining('¿en qué puedo apoyarte hoy?'),
            }),
            action: expect.objectContaining({
              buttons: expect.arrayContaining([
                expect.objectContaining({ reply: expect.objectContaining({ id: 'info_planes' }) }),
                expect.objectContaining({
                  reply: expect.objectContaining({ id: 'realizar_pago' }),
                }),
                expect.objectContaining({
                  reply: expect.objectContaining({
                    id: 'agendar_consulta',
                    title: 'Citas Médicas 🩺',
                  }),
                }),
              ]),
            }),
          }),
        }),
        expect.any(Object),
      );
    });

    const createButtonReplyMessage = (from: string, id: string) => ({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    from,
                    interactive: {
                      type: 'button_reply',
                      button_reply: {
                        id,
                        title: 'button',
                      },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    it('should respond with info_planes', async () => {
      await service.handleIncomingMessage(createMetaMessage('123', 'hola'));
      await service.handleIncomingMessage(createButtonReplyMessage('123', 'info_planes'));

      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          to: '123',
          text: { body: expect.stringContaining('asesores comerciales') },
        }),
        expect.any(Object),
      );
    });

    it('should open flow and NOT offer manual payment proactively on realizar_pago if successful', async () => {
      await service.handleIncomingMessage(createMetaMessage('123', 'hola'));
      await service.handleIncomingMessage(createButtonReplyMessage('123', 'realizar_pago'));

      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          to: '123',
          type: 'interactive',
          interactive: expect.objectContaining({
            type: 'flow',
            action: expect.objectContaining({ name: 'flow' }),
          }),
        }),
        expect.any(Object),
      );

      expect(mockedAxios.post).not.toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          text: { body: expect.stringContaining('pago manual') },
        }),
        expect.any(Object),
      );
    });

    it('should initiate manual payment automatically if sendFlowMessage fails', async () => {
      mockedAxios.post.mockRejectedValueOnce(new Error('Flow failed'));
      await service.handleIncomingMessage(createMetaMessage('123', 'hola'));
      mockedAxios.post.mockClear();
      mockedAxios.post.mockRejectedValueOnce(new Error('Flow failed')); // Reject flow message

      await service.handleIncomingMessage(createButtonReplyMessage('123', 'realizar_pago'));

      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          to: '123',
          text: { body: expect.stringContaining('tipo y número de documento') },
        }),
        expect.any(Object),
      );
    });

    it('should handle webhook failed statuses by initiating manual payment automatically', async () => {
      await service.handleIncomingMessage(createMetaMessage('123', 'hola'));

      // Mock successful flow message send
      mockedAxios.post.mockResolvedValueOnce({
        data: {
          messages: [{ id: 'flow-msg-123' }],
        },
      });
      await service.handleIncomingMessage(createButtonReplyMessage('123', 'realizar_pago'));

      const failedStatusMessage = {
        entry: [
          {
            changes: [
              {
                value: {
                  statuses: [
                    {
                      id: 'flow-msg-123',
                      status: 'failed',
                      recipient_id: '123',
                      errors: [{ code: 130429, title: 'Rate limit hit' }],
                    },
                  ],
                },
              },
            ],
          },
        ],
      };

      await service.handleIncomingMessage(failedStatusMessage);

      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          to: '123',
          text: { body: expect.stringContaining('tipo y número de documento') },
        }),
        expect.any(Object),
      );
    });

    it('should safely ignore failed webhooks for non-flow interactions', async () => {
      const failedStatusMessage = {
        entry: [
          {
            changes: [
              {
                value: {
                  statuses: [
                    {
                      id: 'some-other-msg-id',
                      status: 'failed',
                      recipient_id: '456',
                      errors: [{ code: 1, title: 'error' }],
                    },
                  ],
                },
              },
            ],
          },
        ],
      };
      await service.handleIncomingMessage(failedStatusMessage);

      expect(mockedAxios.post).not.toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          to: '456',
        }),
        expect.any(Object),
      );
    });

    it('should handle manual payment flow successfully', async () => {
      // Setup state by failing the flow message to trigger the fallback state
      await service.handleIncomingMessage(createMetaMessage('123', 'hola'));
      mockedAxios.post.mockRejectedValueOnce(new Error('Flow failed'));
      await service.handleIncomingMessage(createButtonReplyMessage('123', 'realizar_pago'));

      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          to: '123',
          text: { body: expect.stringContaining('tipo y número de documento') },
        }),
        expect.any(Object),
      );

      mockInvoiceService.findPendingInvoicesByIdentityCard.mockResolvedValueOnce([
        {
          id: 'inv1',
          billingMonth: 'Jan 2024',
          totalAmount: '100',
          paidAmount: '0',
          contract: { code: 'CT-1' },
        },
        {
          id: 'inv2',
          billingMonth: 'Feb 2024',
          totalAmount: '50',
          paidAmount: '0',
          contract: { code: 'CT-2' },
        },
      ]);

      await service.handleIncomingMessage(createMetaMessage('123', 'V-1234567'));

      expect(mockInvoiceService.findPendingInvoicesByIdentityCard).toHaveBeenCalledWith(
        '1234567',
        'V',
      );
      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          to: '123',
          text: { body: expect.stringContaining('Contrato CT-1') },
        }),
        expect.any(Object),
      );

      await service.handleIncomingMessage(createMetaMessage('123', '1, 2'));

      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          to: '123',
          type: 'interactive',
          interactive: expect.objectContaining({
            type: 'button',
            body: expect.objectContaining({
              text: expect.stringContaining('Total a pagar: 150.00'),
            }),
            action: expect.objectContaining({
              buttons: expect.arrayContaining([
                expect.objectContaining({ reply: expect.objectContaining({ id: 'pm_zelle' }) }),
              ]),
            }),
          }),
        }),
        expect.any(Object),
      );

      await service.handleIncomingMessage(createButtonReplyMessage('123', 'pm_zelle'));

      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          to: '123',
          text: { body: expect.stringContaining('Zelle: platinumclubadmon2@gmail.com') },
        }),
        expect.any(Object),
      );
    });

    it('should process media capture after flow completion', async () => {
      await service.handleIncomingMessage(createMetaMessage('123', 'hola'));
      await service.handleIncomingMessage(
        createNfmReplyMessage(
          '123',
          JSON.stringify({
            selected_invoices: ['inv1'],
            payment_method: 'zelle',
            total_amount: '100.00',
          }),
        ),
      );

      mockedAxios.get
        .mockResolvedValueOnce({ data: { url: 'https://media.url/123' } }) // First get for URL
        .mockResolvedValueOnce({ data: Buffer.from('test') }); // Second get for Buffer

      mockAwsService.uploadFile.mockResolvedValue(
        'https://test-bucket.s3.amazonaws.com/comprobante.jpg',
      );
      mockOcrService.extractReceiptData.mockResolvedValue({
        referencia: '123456',
        monto: 100,
        nombreBanco: 'Banesco',
      });

      await service.handleIncomingMessage(createMetaMediaMessage('123', 'media123', 'image/jpeg'));

      expect(mockedAxios.get).toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/media123',
        expect.any(Object),
      );
      expect(mockedAxios.get).toHaveBeenCalledWith('https://media.url/123', expect.any(Object));

      expect(mockAwsService.uploadFile).toHaveBeenCalled();
      expect(mockOcrService.extractReceiptData).toHaveBeenCalled();
    });

    it('should process nfm_reply without prior state (notification template scenario)', async () => {
      // Simulate: user receives a notification template with Flow, completes it,
      // but has NO prior state in Redis (never said "hola")
      await service.handleIncomingMessage(
        createNfmReplyMessage(
          '789',
          JSON.stringify({
            selected_invoices: ['inv1'],
            payment_method: 'transferencia',
            total_amount: '50.00',
            doc_number: '12345678',
            doc_type: 'V',
          }),
        ),
      );

      // Should NOT have sent the greeting message
      expect(mockedAxios.post).not.toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          to: '789',
          type: 'interactive',
          interactive: expect.objectContaining({
            type: 'button',
            body: expect.objectContaining({
              text: expect.stringContaining('¿en qué puedo apoyarte hoy?'),
            }),
          }),
        }),
        expect.any(Object),
      );

      // Should have sent the "send capture" message (AWAITING_CAPTURE)
      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          to: '789',
          text: { body: expect.stringContaining('comprobante de pago') },
        }),
        expect.any(Object),
      );

      // Verify state was set correctly to AWAITING_CAPTURE
      const stateData = mockRedisStore.get('chatbot_state:789');
      expect(stateData).toBeDefined();
      const parsedState = JSON.parse(stateData!);
      expect(parsedState.step).toBe('AWAITING_CAPTURE');
      expect(parsedState.selected_invoices).toEqual(['inv1']);
      expect(parsedState.payment_method).toBe('transferencia');
      expect(parsedState.identity_card).toBe('12345678');
      expect(parsedState.type_identity_card).toBe('V');
    });

    it('should process nfm_reply with existing state (normal flow scenario)', async () => {
      // User said "hola", then completed the Flow
      await service.handleIncomingMessage(createMetaMessage('456', 'hola'));

      await service.handleIncomingMessage(
        createNfmReplyMessage(
          '456',
          JSON.stringify({
            selected_invoices: ['inv2'],
            payment_method: 'pago_movil',
            total_amount: '75.00',
          }),
        ),
      );

      // Should have sent the "send capture" message
      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          to: '456',
          text: { body: expect.stringContaining('comprobante de pago') },
        }),
        expect.any(Object),
      );
    });

    it('should handle APPROVE_ button reply and approve eventuality', async () => {
      const eventualitiesService = (
        service as unknown as {
          eventualitiesService: {
            approveEmergency: ReturnType<typeof vi.fn>;
            rejectEmergency: ReturnType<typeof vi.fn>;
          };
        }
      ).eventualitiesService;
      eventualitiesService.approveEmergency.mockResolvedValueOnce({
        claimNumber: '2026000099',
        person: { name: 'Juan Paciente' },
        clinicName: 'Clínica Caracas',
        reservedCoverageAmount: 200,
      });

      const message = {
        entry: [
          {
            changes: [
              {
                value: {
                  messages: [
                    {
                      from: '584140001122',
                      type: 'button',
                      button: {
                        text: 'Aprobar',
                        payload: 'APPROVE_ev-12345',
                      },
                    },
                  ],
                },
              },
            ],
          },
        ],
      };

      await service.handleIncomingMessage(message);

      expect(eventualitiesService.approveEmergency).toHaveBeenCalledWith(
        'ev-12345',
        expect.objectContaining({ userId: 'WHATSAPP:584140001122' }),
      );
      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          to: '584140001122',
          text: { body: expect.stringContaining('SOLICITUD APROBADA EXITOSAMENTE') },
        }),
        expect.any(Object),
      );
    });

    it('should handle REJECT_ button reply and reject eventuality', async () => {
      const eventualitiesService = (
        service as unknown as {
          eventualitiesService: {
            approveEmergency: ReturnType<typeof vi.fn>;
            rejectEmergency: ReturnType<typeof vi.fn>;
          };
        }
      ).eventualitiesService;
      eventualitiesService.rejectEmergency.mockResolvedValueOnce({
        person: { name: 'Maria Paciente' },
        clinicName: 'Clínica Ávila',
      });

      const message = {
        entry: [
          {
            changes: [
              {
                value: {
                  messages: [
                    {
                      from: '584140001122',
                      type: 'button',
                      button: {
                        text: 'Negar',
                        payload: 'REJECT_ev-67890',
                      },
                    },
                  ],
                },
              },
            ],
          },
        ],
      };

      await service.handleIncomingMessage(message);

      expect(eventualitiesService.rejectEmergency).toHaveBeenCalledWith(
        'ev-67890',
        expect.objectContaining({ reason: expect.any(String) }),
        expect.objectContaining({ userId: 'WHATSAPP:584140001122' }),
      );
      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          to: '584140001122',
          text: { body: expect.stringContaining('SOLICITUD RECHAZADA') },
        }),
        expect.any(Object),
      );
    });

    it('should open consultation Meta Flow on agendar_consulta and persist consultation state', async () => {
      await service.handleIncomingMessage(createMetaMessage('584141112233', 'hola'));
      mockedAxios.post.mockResolvedValueOnce({ data: { messages: [{ id: 'cons-msg-1' }] } });

      await service.handleIncomingMessage(
        createButtonReplyMessage('584141112233', 'agendar_consulta'),
      );

      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          to: '584141112233',
          type: 'interactive',
          interactive: expect.objectContaining({
            type: 'flow',
            action: expect.objectContaining({
              parameters: expect.objectContaining({
                flow_id: '987654321',
                flow_action_payload: expect.objectContaining({
                  screen: 'SCREEN_CONSULTATION_IDENTIFICATION',
                }),
              }),
            }),
          }),
        }),
        expect.any(Object),
      );

      const saved = JSON.parse(mockRedisStore.get('chatbot_state:584141112233')!);
      expect(saved.step).toBe('AWAITING_CONSULTATION_FLOW_INTERACTION');
      expect(saved.flow_type).toBe('CONSULTATION');
      expect(saved.consultation_flow_message_id).toBe('cons-msg-1');
    });

    it('should route consultation nfm_reply to ChatbotConsultationService and send confirmation', async () => {
      mockEventualityConsultationService.scheduleConsultation.mockResolvedValueOnce({
        id: 'evt-wa-1',
        claimNumber: '2026000950',
        admissionDate: new Date('2026-12-03T14:00:00Z'),
        clinicName: 'Consultorio SIRCA',
        person: { name: 'María Gómez' },
        doctor: { firstName: 'Luis', lastName: 'Pérez', specialty: 'Medicina Interna' },
      });

      await service.handleIncomingMessage(
        createNfmReplyMessage(
          '584149998877',
          JSON.stringify({
            flow_kind: 'consultation',
            contract_person_id: 'cp-1',
            person_id: 'p-1',
            doctor_id: 'doc-1',
            slot_iso: '2026-12-03T10:00:00-04:00',
            notes: 'Chequeo general',
          }),
        ),
      );

      expect(mockEventualityConsultationService.scheduleConsultation).toHaveBeenCalledWith({
        contractPersonId: 'cp-1',
        personId: 'p-1',
        doctorId: 'doc-1',
        scheduledAt: '2026-12-03T10:00:00-04:00',
        notes: 'Chequeo general',
        bookingChannel: BookingChannel.WHATSAPP,
      });
      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://graph.facebook.com/v25.0/phoneid/messages',
        expect.objectContaining({
          to: '584149998877',
          text: { body: expect.stringContaining('CONSULTA MÉDICA CONFIRMADA') },
        }),
        expect.any(Object),
      );
    });
  });
});
