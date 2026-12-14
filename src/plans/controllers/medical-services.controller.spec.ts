import { Test, TestingModule } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PERMISSIONS_KEY } from '../../auth/decorators';
import { HealthCategory } from '../../contracts/entities/health-declaration.entity';
import { CreateMedicalServiceDto } from '../dto/create-medical-service.dto';
import { QueryMedicalServicesDto } from '../dto/query-medical-services.dto';
import { UpdateMedicalServiceDto } from '../dto/update-medical-service.dto';
import { MedicalService } from '../entities/medical-service.entity';
import { MedicalServiceType } from '../enums/medical-service-type.enum';
import { MedicalServicesService } from '../services/medical-services.service';
import { MedicalServicesController } from './medical-services.controller';

describe('MedicalServicesController', () => {
  let controller: MedicalServicesController;
  let service: MedicalServicesService;

  const mockService: MedicalService = {
    id: 'med-uuid-1',
    code: 'MED-01',
    name: 'Electrocardiograma',
    description: 'Estudio cardiológico',
    serviceType: MedicalServiceType.ESTUDIO_ESPECIAL,
    categoryId: 'cat-uuid-1',
    category: {
      id: 'cat-uuid-1',
      code: 'CAT-01',
      name: 'Cardiología',
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    },
    linkedHealthCategories: [HealthCategory.CARDIOVASCULAR],
    cost: 0,
    salePrice: null,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MedicalServicesController],
      providers: [
        {
          provide: MedicalServicesService,
          useValue: {
            create: jest.fn(),
            findAll: jest.fn(),
            findOne: jest.fn(),
            update: jest.fn(),
            remove: jest.fn(),
            findByHealthCategories: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<MedicalServicesController>(MedicalServicesController);
    service = module.get<MedicalServicesService>(MedicalServicesService);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('create', () => {
    it('should create a medical service', async () => {
      const dto: CreateMedicalServiceDto = {
        code: 'MED-01',
        name: 'Electrocardiograma',
        categoryId: 'cat-uuid-1',
        linkedHealthCategories: [HealthCategory.CARDIOVASCULAR],
        isActive: true,
      };

      jest.spyOn(service, 'create').mockResolvedValue(mockService);

      const result = await controller.create(dto);

      expect(service.create).toHaveBeenCalledWith(dto);
      expect(result).toEqual(mockService);
    });
  });

  describe('findAll', () => {
    it('should return an array of medical services', async () => {
      jest.spyOn(service, 'findAll').mockResolvedValue([mockService]);

      const query: QueryMedicalServicesDto = {
        search: 'electro',
        serviceType: MedicalServiceType.ESTUDIO_ESPECIAL,
      };
      const result = await controller.findAll(query);

      expect(service.findAll).toHaveBeenCalledWith(query);
      expect(result).toEqual([mockService]);
    });

    it('permite lectura del catálogo a médicos APS, consultas, auditores y lectura de eventualidades', () => {
      const findAllPerms = Reflect.getMetadata(
        PERMISSIONS_KEY,
        MedicalServicesController.prototype.findAll,
      ) as string[];
      const findOnePerms = Reflect.getMetadata(
        PERMISSIONS_KEY,
        MedicalServicesController.prototype.findOne,
      ) as string[];

      expect(findAllPerms).toEqual(
        expect.arrayContaining([
          'read:plans',
          'attend:aps',
          'attend:consultations',
          'audit:medical',
        ]),
      );
      expect(findOnePerms).toEqual(
        expect.arrayContaining([
          'read:plans',
          'attend:aps',
          'attend:consultations',
          'audit:medical',
        ]),
      );
    });
  });

  describe('findOne', () => {
    it('should return a single medical service', async () => {
      jest.spyOn(service, 'findOne').mockResolvedValue(mockService);

      const result = await controller.findOne('med-uuid-1');

      expect(service.findOne).toHaveBeenCalledWith('med-uuid-1');
      expect(result).toEqual(mockService);
    });
  });

  describe('update', () => {
    it('should update a medical service', async () => {
      const dto: UpdateMedicalServiceDto = { name: 'Electrocardiograma 12 Derivaciones' };
      const updated = { ...mockService, ...dto } as MedicalService;

      jest.spyOn(service, 'update').mockResolvedValue(updated);

      const result = await controller.update('med-uuid-1', dto);

      expect(service.update).toHaveBeenCalledWith('med-uuid-1', dto);
      expect(result).toEqual(updated);
    });
  });

  describe('remove', () => {
    it('should remove a medical service', async () => {
      jest.spyOn(service, 'remove').mockResolvedValue(mockService);

      const result = await controller.remove('med-uuid-1');

      expect(service.remove).toHaveBeenCalledWith('med-uuid-1');
      expect(result).toEqual(mockService);
    });
  });

  describe('QueryMedicalServicesDto validation', () => {
    it('should normalize empty/whitespace query strings to undefined without validation errors', async () => {
      const dto = plainToInstance(QueryMedicalServicesDto, {
        search: '   ',
        serviceType: '',
        categoryId: ' ',
        isActive: '',
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      expect(dto.search).toBeUndefined();
      expect(dto.serviceType).toBeUndefined();
      expect(dto.categoryId).toBeUndefined();
      expect(dto.isActive).toBeUndefined();
    });
  });
});
