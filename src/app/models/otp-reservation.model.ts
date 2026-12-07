import { PriceCalculationItem } from './price-calculation.model';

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

export interface PriceQuote {
  totalAmount: number;
  startExtraFee: number | null;
  endExtraFee: number | null;
}

export interface ReservationPayload {
  items: PriceCalculationItem[];
  startDate: string;
  endDate: string;
  email: string;
  agreementNumber: string;
  visibleTotalPrice: number;
  visibleStartExtraFee: number | null;
  visibleEndExtraFee: number | null;
  idempotencyKey: string;
  promoCode: string | null;
  customer: {
    name: string;
    surname: string;
    identityNumber: string;
    phone: string;
    address: string;
    notes: { categoryId: string; text: string }[];
    consentAccepted: boolean;
  };
}

export interface ReservationDraft {
  version: 1;
  payload: ReservationPayload;
  challenge: OtpChallenge;
  policy: OtpPolicy;
}
