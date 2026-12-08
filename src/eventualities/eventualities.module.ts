import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AwsModule } from '../aws/aws.module';
import { ContractsModule } from '../contracts/contracts.module';
import { SystemSettingsModule } from '../system-settings/system-settings.module';
import { Person } from '../persons/entities/person.entity';
import { Contract } from '../contracts/entities/contract.entity';
import { ContractCoveragePeriod } from '../contracts/entities/contract-coverage-period.entity';
import { ContractPerson } from '../contracts/entities/contract-person.entity';
import { Eventuality } from './entities/eventuality.entity';
import { EventualityExtractionDetail } from './entities/eventuality-extraction-detail.entity';
import { EventualityMedicalReport } from './entities/eventuality-medical-report.entity';
import { EventualityMovement } from './entities/eventuality-movement.entity';
import { EventualityProviderInvoice } from './entities/eventuality-provider-invoice.entity';
import { EventualityTreatmentItem } from './entities/eventuality-treatment-item.entity';
import { EventualityServiceRequest } from './entities/eventuality-service-request.entity';
import { Doctor } from '../doctors/entities/doctor.entity';
import { MedicalService } from '../plans/entities/medical-service.entity';
import { DoctorsModule } from '../doctors/doctors.module';
import { Cie10Module } from '../cie10/cie10.module';
import { EventualitiesController } from './controllers/eventualities.controller';
import { EventualityHospitalizationController } from './controllers/eventuality-hospitalization.controller';
import { EventualityConsultationController } from './controllers/eventuality-consultation.controller';
import { EventualityConsultationFairnessController } from './controllers/eventuality-consultation-fairness.controller';
import { EventualityQueueController } from './controllers/eventuality-queue.controller';
import { EventualityPdfController } from './controllers/eventuality-pdf.controller';
import { EventualityConsumptionController } from './controllers/eventuality-consumption.controller';
import { EventualityInventoryController } from './controllers/eventuality-inventory.controller';
import { EventualityContractController } from './controllers/eventuality-contract.controller';
import { EventualitiesService } from './services/eventualities.service';
import { EventualityHospitalizationService } from './services/eventuality-hospitalization.service';
import { EventualityBookingService } from './services/eventuality-booking.service';
import { EventualityConsultationService } from './services/eventuality-consultation.service';
import { EventualityConsultationLifecycleService } from './services/eventuality-consultation-lifecycle.service';
import { ConsultationFairnessService } from './services/consultation-fairness.service';
import { EventualityQueueService } from './services/eventuality-queue.service';
import { EventualityOcrService } from './services/eventuality-ocr.service';
import { EventualityPdfService } from './services/eventuality-pdf.service';
import { EventualityStatisticsService } from './services/eventuality-statistics.service';
import { ServiceFrequencyService } from './services/service-frequency.service';
import { EventualityFinalizationService } from './services/eventuality-finalization.service';
import { EventualityStudyService } from './services/eventuality-study.service';
import { EventualityClinicalAttentionService } from './services/eventuality-clinical-attention.service';
import { EventualityInventoryService } from './services/eventuality-inventory.service';
import { EventualityContractOverviewService } from './services/eventuality-contract-overview.service';
import { PdfModule } from '../pdf/pdf.module';
import { ChatbotModule } from '../chatbot/chatbot.module';
import { ExchangeRateModule } from '../exchange-rate/exchange-rate.module';
import { InventoryModule } from '../inventory/inventory.module';
import { NursingModule } from '../nursing/nursing.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Eventuality,
      EventualityExtractionDetail,
      EventualityMedicalReport,
      EventualityMovement,
      EventualityProviderInvoice,
      EventualityTreatmentItem,
      EventualityServiceRequest,
      Doctor,
      MedicalService,
      Person,
      Contract,
      ContractCoveragePeriod,
      ContractPerson,
    ]),
    ContractsModule,
    SystemSettingsModule,
    AwsModule,
    forwardRef(() => ChatbotModule),
    PdfModule,
    ExchangeRateModule,
    DoctorsModule,
    Cie10Module,
    InventoryModule,
    NursingModule,
  ],
  controllers: [
    EventualityQueueController,
    EventualityConsultationFairnessController,
    EventualityHospitalizationController,
    EventualityConsultationController,
    EventualityPdfController,
    EventualityConsumptionController,
    EventualityInventoryController,
    EventualityContractController,
    EventualitiesController,
  ],
  providers: [
    EventualitiesService,
    EventualityHospitalizationService,
    EventualityBookingService,
    EventualityConsultationService,
    EventualityConsultationLifecycleService,
    ConsultationFairnessService,
    EventualityQueueService,
    EventualityOcrService,
    EventualityPdfService,
    EventualityStatisticsService,
    ServiceFrequencyService,
    EventualityFinalizationService,
    EventualityStudyService,
    EventualityClinicalAttentionService,
    EventualityInventoryService,
    EventualityContractOverviewService,
  ],
  exports: [
    EventualitiesService,
    EventualityHospitalizationService,
    EventualityBookingService,
    EventualityConsultationService,
    EventualityConsultationLifecycleService,
    ConsultationFairnessService,
    EventualityQueueService,
    EventualityOcrService,
    EventualityPdfService,
    EventualityStatisticsService,
    ServiceFrequencyService,
    EventualityFinalizationService,
    EventualityStudyService,
    EventualityClinicalAttentionService,
    EventualityInventoryService,
    EventualityContractOverviewService,
    TypeOrmModule,
  ],
})
export class EventualitiesModule {}
