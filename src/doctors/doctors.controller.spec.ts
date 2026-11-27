import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { DoctorsController } from './doctors.controller';
import { DoctorsService } from './doctors.service';
import { DoctorScheduleService } from './services/doctor-schedule.service';
import { AuthGuard, type JwtPayload } from '../auth/guards/auth.guard';
import { PERMISSIONS_KEY } from '../auth/decorators';
import { InvalidDomainOperationException } from '../common/exceptions/domain-exceptions';

describe('DoctorsController', () => {
  let controller: DoctorsController;
  let doctorsService: {
    findDoctorByUserId: ReturnType<typeof vi.fn>;
    updateMyProfile: ReturnType<typeof vi.fn>;
    uploadSignature: ReturnType<typeof vi.fn>;
    uploadSignatureBase64: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    doctorsService = {
      findDoctorByUserId: vi.fn(),
      updateMyProfile: vi.fn(),
      uploadSignature: vi.fn(),
      uploadSignatureBase64: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DoctorsController],
      providers: [
        { provide: DoctorsService, useValue: doctorsService },
        { provide: DoctorScheduleService, useValue: {} },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<DoctorsController>(DoctorsController);
  });

  describe('RBAC permissions metadata', () => {
    it('requires medical permissions on PUT /doctors/me', () => {
      const perms = Reflect.getMetadata(
        PERMISSIONS_KEY,
        DoctorsController.prototype.updateMyProfile,
      );
      expect(perms).toEqual(['attend:aps', 'attend:consultations', 'audit:medical']);
    });

    it('requires medical permissions on POST /doctors/me/signature', () => {
      const perms = Reflect.getMetadata(
        PERMISSIONS_KEY,
        DoctorsController.prototype.uploadMySignature,
      );
      expect(perms).toEqual(['attend:aps', 'attend:consultations', 'audit:medical']);
    });
  });

  describe('updateMyProfile', () => {
    const jwtUser: JwtPayload = {
      userId: 'user-1',
      roleId: 'role-1',
      doctorId: 'doc-1',
    };

    it('throws ForbiddenException when doctor is a medical auditor', async () => {
      doctorsService.findDoctorByUserId.mockResolvedValue({
        id: 'doc-1',
        isMedicalAuditor: true,
      });

      await expect(controller.updateMyProfile(jwtUser, { firstName: 'Intento' })).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('delegates to DoctorsService.updateMyProfile with UpdateMyDoctorProfileDto', async () => {
      doctorsService.findDoctorByUserId.mockResolvedValue({
        id: 'doc-1',
        isMedicalAuditor: false,
      });
      doctorsService.updateMyProfile.mockResolvedValue({ id: 'doc-1', specialty: 'Pediatría' });

      const dto = { specialty: 'Pediatría' };
      const result = await controller.updateMyProfile(jwtUser, dto);

      expect(doctorsService.updateMyProfile).toHaveBeenCalledWith('user-1', dto);
      expect(result).toEqual({ id: 'doc-1', specialty: 'Pediatría' });
    });
  });

  describe('uploadMySignature', () => {
    const jwtUser: JwtPayload = {
      userId: 'user-1',
      roleId: 'role-1',
      doctorId: 'doc-1',
    };

    it('throws InvalidDomainOperationException when user has no doctor profile', async () => {
      doctorsService.findDoctorByUserId.mockResolvedValue(null);

      await expect(controller.uploadMySignature(jwtUser, undefined, 'base64')).rejects.toThrow(
        InvalidDomainOperationException,
      );
    });

    it('throws InvalidDomainOperationException when neither file nor base64 is provided', async () => {
      doctorsService.findDoctorByUserId.mockResolvedValue({
        id: 'doc-1',
        isMedicalAuditor: false,
      });

      await expect(controller.uploadMySignature(jwtUser, undefined, undefined)).rejects.toThrow(
        InvalidDomainOperationException,
      );
    });
  });
});
