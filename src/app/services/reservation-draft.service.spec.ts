import { TestBed } from '@angular/core/testing';
import { createDraft } from '../models/reservation-draft.fixture';
import { ReservationDraftService } from './reservation-draft.service';

const storageKey = 'equipmentRental.pendingReservation.v1';

describe('ReservationDraftService', () => {
  let service: ReservationDraftService;

  beforeEach(() => {
    localStorage.removeItem(storageKey);
    service = TestBed.inject(ReservationDraftService);
  });
  afterEach(() => localStorage.removeItem(storageKey));

  it('restores a pending form after reopening without storing an OTP or JWT', () => {
    const pending = createDraft(new Date(Date.now() + 1800000).toISOString());
    service.save(pending);

    expect(service.read()?.payload.name).toBe('Jan');
    expect(localStorage.getItem(storageKey)).not.toContain('token');
    expect(localStorage.getItem(storageKey)).not.toContain('code":');
  });

  it('removes expired and malformed drafts', () => {
    service.save(createDraft(new Date(Date.now() - 1000).toISOString()));
    expect(service.read()).toBeNull();
    expect(localStorage.getItem(storageKey)).toBeNull();

    localStorage.setItem(storageKey, '{broken');
    expect(service.read()).toBeNull();
  });

  it('clears the draft after confirmation or cancellation', () => {
    service.save(createDraft(new Date(Date.now() + 1800000).toISOString()));
    service.clear();
    expect(service.read()).toBeNull();
  });
});
