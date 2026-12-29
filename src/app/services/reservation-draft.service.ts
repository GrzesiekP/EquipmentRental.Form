import { Injectable } from '@angular/core';
import { ReservationDraft } from '../models/otp-reservation.model';

const STORAGE_KEY = 'equipmentRental.pendingReservation.v1';

@Injectable({ providedIn: 'root' })
export class ReservationDraftService {
  read(): ReservationDraft | null {
    if (typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const draft: unknown = JSON.parse(raw);
      if (!this.isValid(draft) || Date.parse(draft.challenge.draftExpiresAtUtc) <= Date.now()) {
        this.clear();
        return null;
      }
      return draft;
    } catch {
      this.clear();
      return null;
    }
  }

  save(draft: ReservationDraft): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
  }

  clear(): void {
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage can be blocked by browser privacy settings; save() still fails explicitly.
    }
  }

  private isValid(value: unknown): value is ReservationDraft {
    if (!value || typeof value !== 'object') return false;
    const draft = value as ReservationDraft;
    return draft.version === 2 &&
      typeof draft.draftKey === 'string' &&
      typeof draft.payload?.email === 'string' &&
      Array.isArray(draft.payload.equipment) && draft.payload.equipment.length > 0 &&
      typeof draft.challenge?.challenge === 'string' &&
      Number.isFinite(Date.parse(draft.challenge?.draftExpiresAtUtc));
  }
}
