import { TestBed } from '@angular/core/testing';
import { ReservationDraft } from '../models/otp-reservation.model';
import { ReservationDraftService } from './reservation-draft.service';

const storageKey = 'equipmentRental.pendingReservation.v1';

function draft(expiresAt: string): ReservationDraft {
  return {
    version: 1,
    policy: {
      codeLifetimeSeconds: 600, draftLifetimeSeconds: 1800, ticketLifetimeSeconds: 1800,
      resendCooldownSeconds: 60, maxAttempts: 5, maxSendsPerWindow: 6,
      sendWindowSeconds: 3600, ipRequestsPerWindow: 120, ipWindowSeconds: 60, policyCacheSeconds: 60,
    },
    challenge: { challenge: 'challenge', codeExpiresAtUtc: expiresAt, draftExpiresAtUtc: expiresAt },
    payload: {
      items: [{ categoryId: '00000000-0000-0000-0000-000000000001', amount: 1 }],
      startDate: '2026-12-10T10:00:00', endDate: '2026-12-11T10:00:00',
      email: 'jan@example.com', agreementNumber: 'FORM-id', idempotencyKey: crypto.randomUUID(),
      visibleTotalPrice: 100, visibleStartExtraFee: null, visibleEndExtraFee: null,
      promoCode: null,
      customer: {
        name: 'Jan', surname: 'Kowalski', identityNumber: '12345678901',
        phone: '123456789', address: 'Kraków', notes: [], consentAccepted: true,
      },
    },
  };
}

describe('ReservationDraftService', () => {
  let service: ReservationDraftService;

  beforeEach(() => {
    localStorage.removeItem(storageKey);
    service = TestBed.inject(ReservationDraftService);
  });
  afterEach(() => localStorage.removeItem(storageKey));

  it('restores a pending form after reopening without storing an OTP or JWT', () => {
    const pending = draft(new Date(Date.now() + 1800000).toISOString());
    service.save(pending);

    expect(service.read()?.payload.customer.name).toBe('Jan');
    expect(localStorage.getItem(storageKey)).not.toContain('token');
    expect(localStorage.getItem(storageKey)).not.toContain('code":');
  });

  it('removes expired and malformed drafts', () => {
    service.save(draft(new Date(Date.now() - 1000).toISOString()));
    expect(service.read()).toBeNull();
    expect(localStorage.getItem(storageKey)).toBeNull();

    localStorage.setItem(storageKey, '{broken');
    expect(service.read()).toBeNull();
  });

  it('clears the draft after confirmation or cancellation', () => {
    service.save(draft(new Date(Date.now() + 1800000).toISOString()));
    service.clear();
    expect(service.read()).toBeNull();
  });
});
