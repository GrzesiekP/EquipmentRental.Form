import { RentalFormData } from './equipment-rental.model';

export interface OtpPolicy {
  codeLifetimeSeconds: number;
  draftLifetimeSeconds: number;
  ticketLifetimeSeconds: number;
  resendCooldownSeconds: number;
  maxAttempts: number;
  maxSendsPerWindow: number;
  sendWindowSeconds: number;
  ipRequestsPerWindow: number;
  ipWindowSeconds: number;
  policyCacheSeconds: number;
}

export interface OtpChallenge {
  challenge: string;
  codeExpiresAtUtc: string;
  draftExpiresAtUtc: string;
}

export interface OtpVerification {
  token: string;
  expiresAtUtc: string;
}

export interface ReservationDraft {
  version: 2;
  draftKey: string;
  payload: RentalFormData;
  challenge: OtpChallenge;
  policy: OtpPolicy;
}
