import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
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
import { OtpRetryCountdown } from '../../services/otp-retry-countdown';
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
  readonly verificationForm = new FormGroup({ code: this.code });
  readonly draft = signal<ReservationDraft | null>(null);
  readonly busy = signal(false);
  readonly sendRetry = new OtpRetryCountdown();
  readonly verifyRetry = new OtpRetryCountdown();
  readonly error = signal('');
  readonly info = signal('');
  readonly sent = signal(false);
  readonly deliveryUncertain = signal(false);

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
    if (!draft || this.busy() || this.verifyRetry.remaining() || this.deliveryUncertain() || this.code.invalid) {
      this.code.markAsTouched();
      return;
    }
    this.busy.set(true);
    this.error.set('');
    this.info.set('');
    let verified = false;
    this.otp.verify(draft.challenge.challenge, this.code.value).pipe(
      switchMap(() => {
        verified = true;
        return this.submission.submitReservation(draft.payload);
      }),
    ).subscribe({
      next: () => {
        this.busy.set(false);
        this.drafts.clear();
        this.draft.set(null);
        this.sent.set(true);
        this.code.reset();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        if (!verified) {
          if (!this.verifyRetry.start(error)) {
            this.error.set(error.status === 429
              ? 'Za dużo prób potwierdzenia kodu. Spróbuj ponownie później.'
              : 'Kod jest nieprawidłowy lub wygasł. Spróbuj ponownie.');
          }
        } else if (error.status === 400) {
          this.error.set('Nieprawidłowy okres wypożyczenia. Anuluj i popraw termin w formularzu.');
        } else {
          this.deliveryUncertain.set(true);
          this.error.set('Nie udało się potwierdzić wysyłki. Przed ponowną próbą skontaktuj się z wypożyczalnią, aby nie powielić rezerwacji.');
        }
      },
    });
  }

  resend(): void {
    const draft = this.draft();
    if (!draft || this.busy() || this.sendRetry.remaining()) return;
    this.busy.set(true);
    this.error.set('');
    this.info.set('');
    this.otp.policy().pipe(
      switchMap(policy => this.otp.request(draft.payload.email, draft.draftKey)
        .pipe(tap(challenge => {
          const updated = { ...draft, policy, challenge };
          try {
            this.drafts.save(updated);
            this.draft.set(updated);
            this.code.reset();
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
        if (!this.sendRetry.start(error)) {
          this.error.set(error.status === 429
            ? 'Za dużo prób wysłania kodu. Spróbuj ponownie później.'
            : 'Nie udało się wysłać nowego kodu.');
        }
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

}
