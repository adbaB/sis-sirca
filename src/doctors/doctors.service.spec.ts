import { describe, expect, it, vi, beforeEach } from 'vitest';
import { Repository } from 'typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DoctorsService } from './doctors.service';
import { Doctor } from './entities/doctor.entity';
import { User } from '../users/entities/user.entity';
import { AwsService } from '../aws/aws.service';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../common/exceptions/domain-exceptions';
import { UpdateMyDoctorProfileDto } from './dto/update-my-doctor-profile.dto';

describe('DoctorsService', () => {
  let service: DoctorsService;
  let doctorRepo: {
    findOne: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
  };
  let userRepo: {
    findOne: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  let awsService: {
    uploadFile: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    doctorRepo = {
      findOne: vi.fn(),
      save: vi.fn((d: Doctor) => Promise.resolve(d)),
    };
    userRepo = {
      findOne: vi.fn(),
      update: vi.fn(),
    };
    awsService = {
      uploadFile: vi.fn(),
    };

    service = new DoctorsService(
      doctorRepo as unknown as Repository<Doctor>,
      userRepo as unknown as Repository<User>,
      awsService as unknown as AwsService,
    );
  });

  describe('updateMyProfile', () => {
    it('throws EntityNotFoundException if user does not exist', async () => {
      userRepo.findOne.mockResolvedValue(null);

      await expect(service.updateMyProfile('user-404', { firstName: 'Carlos' })).rejects.toThrow(
        EntityNotFoundException,
      );
    });

    it('blocks auto-creation and throws InvalidDomainOperationException when user has no doctorId', async () => {
      userRepo.findOne.mockResolvedValue({
        id: 'user-1',
        email: 'med@sirca.com',
        doctorId: null,
      });

      await expect(
        service.updateMyProfile('user-1', {
          firstName: 'Carlos',
          lastName: 'Pérez',
          identityCard: '12345678',
          specialty: 'Medicina Interna',
          mpps: 'MPPS-123',
        }),
      ).rejects.toThrow(InvalidDomainOperationException);
      expect(doctorRepo.save).not.toHaveBeenCalled();
    });

    it('updates only editable fields explicitly without mutating privilege flags', async () => {
      userRepo.findOne.mockResolvedValue({
        id: 'user-1',
        doctorId: 'doc-1',
      });
      const existingDoctor = {
        id: 'doc-1',
        firstName: 'Ana',
        lastName: 'Gómez',
        typeIdentityCard: 'V',
        identityCard: '11223344',
        graduationDate: null,
        specialty: 'Pediatría',
        mpps: 'MPPS-100',
        comezu: null,
        phone: null,
        email: 'ana@sirca.com',
        digitalSignatureUrl: null,
        isActive: true,
        canAttendAps: false,
        canScheduleConsultations: true,
        isMedicalAuditor: false,
      } as Doctor;
      doctorRepo.findOne.mockResolvedValue(existingDoctor);

      const maliciousPayload = {
        firstName: '  Ana María  ',
        specialty: 'Cardiología',
        canAttendAps: true,
        isMedicalAuditor: true,
        isActive: false,
      } as unknown as UpdateMyDoctorProfileDto;

      const updated = await service.updateMyProfile('user-1', maliciousPayload);

      expect(updated.firstName).toBe('Ana María');
      expect(updated.specialty).toBe('Cardiología');
      expect(updated.canAttendAps).toBe(false);
      expect(updated.isMedicalAuditor).toBe(false);
      expect(updated.isActive).toBe(true);
      expect(doctorRepo.save).toHaveBeenCalledTimes(1);
    });
  });

  describe('UpdateMyDoctorProfileDto validation', () => {
    it('rejects non-whitelisted privilege fields such as isMedicalAuditor and canAttendAps', async () => {
      const dto = plainToInstance(UpdateMyDoctorProfileDto, {
        firstName: 'Pedro',
        isMedicalAuditor: false,
        canAttendAps: true,
        canScheduleConsultations: true,
        userId: '550e8400-e29b-41d4-a716-446655440000',
        isActive: true,
        defaultMedicalServiceId: '550e8400-e29b-41d4-a716-446655440001',
      });

      const errors = await validate(dto, {
        whitelist: true,
        forbidNonWhitelisted: true,
      });

      const rejectedProps = errors.map((e) => e.property);
      expect(rejectedProps).toEqual(
        expect.arrayContaining([
          'isMedicalAuditor',
          'canAttendAps',
          'canScheduleConsultations',
          'userId',
          'isActive',
          'defaultMedicalServiceId',
        ]),
      );
    });
  });
});
