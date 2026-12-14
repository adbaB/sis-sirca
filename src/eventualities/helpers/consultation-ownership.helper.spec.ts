import { describe, expect, it } from 'vitest';
import { UnauthorizedDomainException } from '../../common/exceptions/domain-exceptions';
import { EventualityType } from '../entities/eventuality.entity';
import { assertDoctorClinicalAccess } from './consultation-ownership.helper';

describe('consultation-ownership.helper', () => {
  it('rejects any mutation when isMedicalAuditor is true even with other permissions', () => {
    expect(() =>
      assertDoctorClinicalAccess({
        userPermissions: ['attend:aps', 'audit:medical'],
        userDoctorId: 'doc-1',
        isMedicalAuditor: true,
        eventuality: { type: EventualityType.APS, doctorId: 'doc-1' },
        action: 'redactar informe',
      }),
    ).toThrow(UnauthorizedDomainException);
  });

  it('rejects mutation when user only has audit:medical permission', () => {
    expect(() =>
      assertDoctorClinicalAccess({
        userPermissions: ['audit:medical', 'read:eventualities'],
        userDoctorId: 'doc-1',
        isMedicalAuditor: false,
        eventuality: { type: EventualityType.CONSULTATION, doctorId: 'doc-1' },
      }),
    ).toThrow(UnauthorizedDomainException);
  });

  it('allows Medico Consultas (attend:consultations) on own CONSULTATION eventuality', () => {
    expect(() =>
      assertDoctorClinicalAccess({
        userPermissions: ['attend:consultations', 'read:eventualities'],
        userDoctorId: 'doc-1',
        isMedicalAuditor: false,
        eventuality: { type: EventualityType.CONSULTATION, doctorId: 'doc-1' },
      }),
    ).not.toThrow();
  });

  it('rejects Medico Consultas when eventuality belongs to another doctor', () => {
    expect(() =>
      assertDoctorClinicalAccess({
        userPermissions: ['attend:consultations'],
        userDoctorId: 'doc-1',
        isMedicalAuditor: false,
        eventuality: { type: EventualityType.CONSULTATION, doctorId: 'doc-2' },
      }),
    ).toThrow(UnauthorizedDomainException);
  });

  it('rejects Medico Consultas when userDoctorId is missing', () => {
    expect(() =>
      assertDoctorClinicalAccess({
        userPermissions: ['attend:consultations'],
        userDoctorId: null,
        isMedicalAuditor: false,
        eventuality: { type: EventualityType.CONSULTATION, doctorId: 'doc-1' },
      }),
    ).toThrow(UnauthorizedDomainException);
  });

  it('rejects Medico Consultas when eventuality type is APS or EMERGENCY', () => {
    expect(() =>
      assertDoctorClinicalAccess({
        userPermissions: ['attend:consultations'],
        userDoctorId: 'doc-1',
        isMedicalAuditor: false,
        eventuality: { type: EventualityType.APS, doctorId: 'doc-1' },
      }),
    ).toThrow(UnauthorizedDomainException);

    expect(() =>
      assertDoctorClinicalAccess({
        userPermissions: ['attend:consultations'],
        userDoctorId: 'doc-1',
        isMedicalAuditor: false,
        eventuality: { type: EventualityType.EMERGENCY, doctorId: 'doc-1' },
      }),
    ).toThrow(UnauthorizedDomainException);
  });

  it('allows roles with update:eventualities, manage:eventualities, or attend:aps', () => {
    for (const perm of ['update:eventualities', 'manage:eventualities', 'attend:aps']) {
      expect(() =>
        assertDoctorClinicalAccess({
          userPermissions: [perm],
          userDoctorId: 'doc-other',
          isMedicalAuditor: false,
          eventuality: { type: EventualityType.CONSULTATION, doctorId: 'doc-1' },
        }),
      ).not.toThrow();
    }
  });

  it('allows Medico Consultas when assigned as interconsultant on an APS eventuality', () => {
    expect(() =>
      assertDoctorClinicalAccess({
        userPermissions: ['attend:consultations'],
        userDoctorId: 'doc-ic-2',
        isMedicalAuditor: false,
        eventuality: { type: EventualityType.APS, doctorId: 'doc-1' },
        assignedInterconsultationDoctorIds: ['doc-ic-2'],
      }),
    ).not.toThrow();
  });

  it('rejects users with no clinical write permissions', () => {
    expect(() =>
      assertDoctorClinicalAccess({
        userPermissions: ['read:eventualities'],
        userDoctorId: 'doc-1',
        isMedicalAuditor: false,
        eventuality: { type: EventualityType.CONSULTATION, doctorId: 'doc-1' },
      }),
    ).toThrow(UnauthorizedDomainException);
  });
});
