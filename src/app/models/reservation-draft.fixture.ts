import { ReservationDraft } from './otp-reservation.model';

export function createDraft(expiresAt = new Date(Date.now() + 1800000).toISOString()): ReservationDraft {
  return {
    version: 2,
    draftKey: crypto.randomUUID(),
    policy: {
      codeLifetimeSeconds: 600, draftLifetimeSeconds: 1800, ticketLifetimeSeconds: 1800,
      resendCooldownSeconds: 60, maxAttempts: 5, maxSendsPerWindow: 6,
      sendWindowSeconds: 3600, ipRequestsPerWindow: 120, ipWindowSeconds: 60, policyCacheSeconds: 60,
    },
    challenge: { challenge: 'challenge', codeExpiresAtUtc: expiresAt, draftExpiresAtUtc: expiresAt },
    payload: {
      submitDate: '2026-12-09 11:00:00',
      name: 'Jan', surname: 'Kowalski', peselOrdId: '12345678901',
      phone: '123456789', email: 'jan@example.com', address: 'Kraków',
      pickupDate: '2026-12-10', pickupHour: '10:00:00',
      returnDate: '2026-12-11', returnHour: '18:00:00',
      equipment: [{ type: 'Czekan', quantity: 1, comments: '65 cm' }],
      promoCode: null,
    },
  };
}
