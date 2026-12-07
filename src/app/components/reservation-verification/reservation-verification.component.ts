import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { switchMap, tap } from 'rxjs';
import { ReservationDraft } from '../../models/otp-reservation.model';
import { ReservationDraftService } from '../../services/reservation-draft.service';
import { ReservationOtpService } from '../../services/reservation-otp.service';
import { FormSubmissionService } from '../../services/form-submission.service';

@Component({
  selector: 'app-reservation-verification',
  imports: [CommonModule, ReactiveFormsModule, MatButtonModule, MatCardModule, MatFormFieldModule, MatInputModule],
  templateUrl: './reservation-verification.component.html',
  styleUrl: './reservation-verification.component.css',
})
export class ReservationVerificationComponent implements OnInit {
  private readonly drafts = inject(ReservationDraftService);
  private readonly otp = inject(ReservationOtpService);
  private readonly submission = inject(FormSubmissionService);
  readonly router = inject(Router);

  readonly code = new FormControl('', { nonNullable: true, validators: [
    Validators.required, Validators.pattern(/^\d{8}$/),
  ] });
  readonly draft = signal<ReservationDraft | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly info = signal('');
  readonly submissionId = signal('');
  readonly priceChanged = signal(false);
  readonly verified = signal(false);
  private token: string | null = null;

  ngOnInit(): void {
    const draft = this.drafts.read();
    if (!draft) {
      void this.router.navigate(['/']);
      return;
    }
    this.draft.set(draft);
    this.otp.policy().subscribe({
      next: policy => this.draft.update(value => value ? { ...value, policy } : null),
      error: () => { /* An already started draft has the last policy; API still enforces current limits. */ },
    });
  }

  verify(): void {
    const draft = this.draft();
    if (!draft || this.busy() || this.code.invalid) {
      this.code.markAsTouched();
      return;
    }
    this.busy.set(true);
    this.error.set('');
    this.otp.verify(draft.challenge.challenge, this.code.value).subscribe({
      next: result => {
        this.token = result.token;
        this.verified.set(true);
        this.code.reset();
        this.submit();
      },
      error: error => {
        this.busy.set(false);
        this.error.set(this.messageFor(error, 'Kod jest nieprawidłowy lub wygasł. Spróbuj ponownie.'));
      },
    });
  }

  submit(): void {
    const draft = this.draft();
    if (!draft || !this.token) return;
    this.busy.set(true);
    this.error.set('');
    this.submission.submitReservation(draft.payload, this.token).subscribe({
      next: result => {
        this.busy.set(false);
        this.token = null;
        this.verified.set(false);
        this.drafts.clear();
        this.draft.set(null);
        this.submissionId.set(result.submissionId);
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        if (error.status === 409 && error.error?.error === 'draft_already_submitted_with_different_data') {
          this.error.set('Ten szkic został już zapisany z innymi danymi. Nie wysyłaj go ponownie; skontaktuj się z obsługą, jeśli nie masz numeru zgłoszenia.');
        } else if (error.status === 409 && !this.priceChanged()) {
          this.refreshQuote(draft);
        } else if (error.status === 401 || error.status === 403) {
          this.token = null;
          this.verified.set(false);
          this.priceChanged.set(false);
          this.error.set('Potwierdzenie wygasło lub zostało unieważnione. Poproś o nowy kod.');
        } else {
          this.error.set(this.messageFor(error, 'Nie udało się wysłać rezerwacji. Spróbuj ponownie.'));
        }
      },
    });
  }

  resend(): void {
    const draft = this.draft();
    if (!draft || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.otp.policy().pipe(
      switchMap(policy => this.otp.request(draft.payload.email, draft.payload.idempotencyKey)
        .pipe(tap(challenge => {
          const updated = { ...draft, policy, challenge };
          try {
            this.drafts.save(updated);
            this.draft.set(updated);
            this.code.reset();
            this.token = null;
            this.verified.set(false);
            this.priceChanged.set(false);
            this.info.set('Nowy kod został wysłany. Poprzedni kod jest nieważny.');
          } catch {
            this.error.set('Nie udało się zapisać nowego kodu w przeglądarce.');
            this.otp.cancel(challenge.challenge).subscribe({
              error: () => this.error.set('Nie udało się unieważnić nowego kodu; wygaśnie automatycznie.'),
            });
          }
        }))),
    ).subscribe({
      next: () => this.busy.set(false),
      error: error => {
        this.busy.set(false);
        this.error.set(this.messageFor(error, 'Nie udało się wysłać nowego kodu.'));
      },
    });
  }

  cancel(): void {
    const draft = this.draft();
    if (!draft || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.otp.cancel(draft.challenge.challenge).subscribe({
      next: () => {
        this.token = null;
        this.verified.set(false);
        this.drafts.clear();
        this.draft.set(null);
        void this.router.navigate(['/']);
      },
      error: () => {
        this.busy.set(false);
        this.error.set('Nie udało się unieważnić kodu. Spróbuj ponownie.');
      },
    });
  }

  private refreshQuote(draft: ReservationDraft): void {
    this.busy.set(true);
    this.otp.quote(draft.payload).subscribe({
      next: quote => {
        const updated: ReservationDraft = {
          ...draft,
          payload: {
            ...draft.payload,
            visibleTotalPrice: quote.totalAmount,
            visibleStartExtraFee: quote.startExtraFee,
            visibleEndExtraFee: quote.endExtraFee,
          },
        };
        try {
          this.drafts.save(updated);
          this.draft.set(updated);
          this.priceChanged.set(true);
          this.error.set('Cena lub warunki się zmieniły. Sprawdź nową kwotę i zatwierdź ponownie.');
        } catch {
          this.error.set('Nie udało się zachować zaktualizowanej wyceny.');
        }
        this.busy.set(false);
      },
      error: () => {
        this.busy.set(false);
        this.error.set('Nie udało się pobrać aktualnej wyceny. Spróbuj ponownie.');
      },
    });
  }

  private messageFor(error: HttpErrorResponse, fallback: string): string {
    const retry = error.headers?.get('Retry-After');
    return error.status === 429 && retry
      ? `Limit prób. Spróbuj ponownie za ${retry} s.`
      : fallback;
  }
}
