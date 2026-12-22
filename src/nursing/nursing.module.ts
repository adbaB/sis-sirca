import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemCounter } from '../common/entities/system-counter.entity';
import { ContractPerson } from '../contracts/entities/contract-person.entity';
import { ContractsModule } from '../contracts/contracts.module';
import { Doctor } from '../doctors/entities/doctor.entity';
import { Eventuality } from '../eventualities/entities/eventuality.entity';
import { EventualityExtractionDetail } from '../eventualities/entities/eventuality-extraction-detail.entity';
import { EventualityMovement } from '../eventualities/entities/eventuality-movement.entity';
import { EventualityTreatmentItem } from '../eventualities/entities/eventuality-treatment-item.entity';
import { InventoryModule } from '../inventory/inventory.module';
import { PdfModule } from '../pdf/pdf.module';
import { Person } from '../persons/entities/person.entity';
import { SystemSettingsModule } from '../system-settings/system-settings.module';
import { User } from '../users/entities/user.entity';
import { NursingOrdersController } from './controllers/nursing-orders.controller';
import { NursingVitalSignsController } from './controllers/nursing-vital-signs.controller';
import { EventualityVitalSigns } from './entities/eventuality-vital-signs.entity';
import { TreatmentApplicationMaterial } from './entities/treatment-application-material.entity';
import { TreatmentApplicationOrder } from './entities/treatment-application-order.entity';
import { TreatmentApplicationOrderItem } from './entities/treatment-application-order-item.entity';
import { NursingOrdersCommandService } from './services/nursing-orders-command.service';
import { NursingOrdersQueryService } from './services/nursing-orders-query.service';
import { NursingPdfService } from './services/nursing-pdf.service';
import { NursingTreatmentExecutionService } from './services/nursing-treatment-execution.service';
import { NursingVitalSignsService } from './services/nursing-vital-signs.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      TreatmentApplicationOrder,
      TreatmentApplicationOrderItem,
      TreatmentApplicationMaterial,
      EventualityVitalSigns,
      SystemCounter,
      Eventuality,
      EventualityExtractionDetail,
      EventualityMovement,
      EventualityTreatmentItem,
      Doctor,
      User,
      Person,
      ContractPerson,
    ]),
    InventoryModule,
    ContractsModule,
    PdfModule,
    SystemSettingsModule,
  ],
  controllers: [NursingOrdersController, NursingVitalSignsController],
  providers: [
    NursingOrdersQueryService,
    NursingOrdersCommandService,
    NursingTreatmentExecutionService,
    NursingPdfService,
    NursingVitalSignsService,
  ],
  exports: [NursingOrdersCommandService, NursingOrdersQueryService, NursingVitalSignsService],
})
export class NursingModule {}
