import { describe, expect, it } from 'vitest';
import { MedicalService } from '../../plans/entities/medical-service.entity';
import { EventualityServiceRequest } from '../entities/eventuality-service-request.entity';
import { buildStudyPreloadSpecs } from './eventuality-study.helper';

describe('eventuality-study.helper — buildStudyPreloadSpecs', () => {
  const srvLab = { id: 'srv-lab', name: 'Perfil 20', cost: 20, salePrice: 40 } as MedicalService;
  const srvEco = { id: 'srv-eco', name: 'Eco Abdominal', cost: 30, salePrice: 0 } as MedicalService;
  const srvRx = { id: 'srv-rx', name: 'Rx Tórax', cost: 25, salePrice: 50 } as MedicalService;

  it('preloads pending requests and appends extra selected validatedServices without duplicates', () => {
    const requests = [
      {
        id: 'req-1',
        medicalServiceId: 'srv-lab',
        serviceName: 'Perfil 20',
      },
      {
        id: 'req-2',
        medicalServiceId: null,
        serviceName: 'Orden texto libre Eco',
      },
    ] as EventualityServiceRequest[];

    const validatedServices = [srvEco, srvLab, srvRx];
    const srvById = new Map(validatedServices.map((s) => [s.id, s]));

    const specs = buildStudyPreloadSpecs(requests, srvById, validatedServices, 2.0);

    expect(specs).toEqual([
      { medicalServiceId: 'srv-lab', itemName: 'Perfil 20', cost: 20, salePrice: 40 },
      {
        medicalServiceId: 'srv-eco',
        itemName: 'Orden texto libre Eco',
        cost: 30,
        salePrice: 60,
      },
      { medicalServiceId: 'srv-rx', itemName: 'Rx Tórax', cost: 25, salePrice: 50 },
    ]);
  });

  it('preloads all validatedServices when requests is empty', () => {
    const validatedServices = [srvLab, srvEco];
    const srvById = new Map(validatedServices.map((s) => [s.id, s]));

    const specs = buildStudyPreloadSpecs([], srvById, validatedServices, 2.5);

    expect(specs).toEqual([
      { medicalServiceId: 'srv-lab', itemName: 'Perfil 20', cost: 20, salePrice: 40 },
      { medicalServiceId: 'srv-eco', itemName: 'Eco Abdominal', cost: 30, salePrice: 75 },
    ]);
  });
});
