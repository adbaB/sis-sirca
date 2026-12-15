import { forwardRef, Module } from '@nestjs/common';
import { ChatbotController } from './chatbot.controller';
import { ChatbotAnalyticsController } from './chatbot-analytics.controller';
import { ChatbotService } from './services/chatbot.service';
import { AwsModule } from '../aws/aws.module';
import { EmailModule } from '../email/email.module';
import { OcrModule } from '../ocr/ocr.module';
import { PersonsModule } from '../persons/persons.module';
import { EventualitiesModule } from '../eventualities/eventualities.module';
import { MetaWhatsappService } from './services/meta-whatsapp.service';
import { ChatbotStateService } from './services/chatbot-state.service';
import { ChatbotPaymentService } from './services/chatbot-payment.service';

import { AwaitingCaptureStep } from './steps/stepsImp/AwaitingCapture.step';
import { AwaitingZelleHolderStep } from './steps/stepsImp/AwaitingZelleHolder.step';
import { AwaitingConfirmationStep } from './steps/stepsImp/AwaitingConfirmation.step';
import { AwaitingDocInfoManualStep } from './steps/stepsImp/AwaitingDocInfoManual.step';
import { AwaitingFlowInteractionStep } from './steps/stepsImp/AwaitingFlowInteraction.step';
import { AwaitingInvoiceSelectionManualStep } from './steps/stepsImp/AwaitingInvoiceSelectionManual.step';
import { AwaitingManualInputStep } from './steps/stepsImp/AwaitingManualInput.step';
import { AwaitingPaymentMethodManualStep } from './steps/stepsImp/AwaitingPaymentMethodManual.step';
import { IStepHandler } from './steps/step-handler.interface';
import { MetaFlowService } from './services/meta-flow.service';
import { FetchPaymentDetailHandler } from './steps/flowHandlersImp/fetchPaymentDetail.handler';
import { FetchInvoiceHandler } from './steps/flowHandlersImp/fetchInvoice.handler';
import { FlowActionHandler } from './steps/flow-handler.interface';
import { ChatbotAnalyticsService } from './services/chatbot-analytics.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChatbotInteraction } from './entities/chatbot-interaction.entity';
import { Invoice } from '../billing/invoices/entities/invoice.entity';
import { ContractCoveragePeriod } from '../contracts/entities/contract-coverage-period.entity';
import { ContractPerson } from '../contracts/entities/contract-person.entity';
import { Doctor } from '../doctors/entities/doctor.entity';
import { Eventuality } from '../eventualities/entities/eventuality.entity';
import { Person } from '../persons/entities/person.entity';
import { ChatbotConsultationService } from './services/chatbot-consultation.service';
import { ConsultationEligibilityResolverService } from './services/consultation-eligibility-resolver.service';
import { FetchConsultationAffiliatesHandler } from './steps/flowHandlersImp/fetchConsultationAffiliates.handler';
import { FetchConsultationDatesHandler } from './steps/flowHandlersImp/fetchConsultationDates.handler';
import { FetchConsultationDoctorsHandler } from './steps/flowHandlersImp/fetchConsultationDoctors.handler';
import { FetchConsultationSlotsHandler } from './steps/flowHandlersImp/fetchConsultationSlots.handler';
import { FetchConsultationSpecialtiesHandler } from './steps/flowHandlersImp/fetchConsultationSpecialties.handler';

const stepHandlersProvider = {
  provide: 'STEP_HANDLERS',
  useFactory: (...steps: IStepHandler[]) => steps,
  inject: [
    AwaitingCaptureStep,
    AwaitingZelleHolderStep,
    AwaitingConfirmationStep,
    AwaitingDocInfoManualStep,
    AwaitingFlowInteractionStep,
    AwaitingInvoiceSelectionManualStep,
    AwaitingManualInputStep,
    AwaitingPaymentMethodManualStep,
  ],
};

import { ExchangeRateModule } from '../exchange-rate/exchange-rate.module';
import { ReminderService } from './services/reminder.service';
import { AbandonedTasksService } from './services/abandoned-task.service';
import { InvoiceModule } from '../billing/invoices/invoice.module';
import { PaymentModule } from '../billing/payments/payment.module';

const flowHandlersProvider = {
  provide: 'FLOW_HANDLERS',
  useFactory: (...handlers: FlowActionHandler[]) => handlers,
  inject: [
    FetchInvoiceHandler,
    FetchPaymentDetailHandler,
    FetchConsultationAffiliatesHandler,
    FetchConsultationSpecialtiesHandler,
    FetchConsultationDoctorsHandler,
    FetchConsultationDatesHandler,
    FetchConsultationSlotsHandler,
  ],
};

@Module({
  imports: [
    AwsModule,
    EmailModule,
    OcrModule,
    InvoiceModule,
    PaymentModule,
    PersonsModule,
    ExchangeRateModule,
    forwardRef(() => EventualitiesModule),
    TypeOrmModule.forFeature([
      ChatbotInteraction,
      Invoice,
      Person,
      ContractPerson,
      ContractCoveragePeriod,
      Doctor,
      Eventuality,
    ]),
  ],
  controllers: [ChatbotController, ChatbotAnalyticsController],
  providers: [
    AbandonedTasksService,
    ChatbotService,
    MetaWhatsappService,
    ReminderService,
    ChatbotAnalyticsService,
    ChatbotStateService,
    ChatbotPaymentService,
    ChatbotConsultationService,
    ConsultationEligibilityResolverService,
    AwaitingCaptureStep,
    AwaitingZelleHolderStep,
    AwaitingConfirmationStep,
    AwaitingDocInfoManualStep,
    AwaitingFlowInteractionStep,
    AwaitingInvoiceSelectionManualStep,
    AwaitingManualInputStep,
    AwaitingPaymentMethodManualStep,
    stepHandlersProvider,
    MetaFlowService,
    FetchInvoiceHandler,
    FetchPaymentDetailHandler,
    FetchConsultationAffiliatesHandler,
    FetchConsultationSpecialtiesHandler,
    FetchConsultationDoctorsHandler,
    FetchConsultationDatesHandler,
    FetchConsultationSlotsHandler,
    flowHandlersProvider,
  ],
  exports: [MetaWhatsappService],
})
export class ChatbotModule {}
