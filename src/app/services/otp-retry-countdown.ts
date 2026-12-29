import { DestroyRef, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';

export class OtpRetryCountdown {
  readonly remaining = signal('');
  private readonly destroyRef = inject(DestroyRef);
  private timer?: number;

  constructor() {
    this.destroyRef.onDestroy(() => window.clearInterval(this.timer));
  }

  start(error: HttpErrorResponse): boolean {
    if (error.status !== 429 || this.destroyRef.destroyed) return false;
    const seconds = Number(error.headers?.get('Retry-After'));
    if (!Number.isSafeInteger(seconds) || seconds <= 0) return false;

    // Recalculate from the deadline so a background tab never extends the wait.
    const deadline = Date.now() + seconds * 1000;
    const update = () => {
      const left = Math.ceil((deadline - Date.now()) / 1000);
      if (left <= 0) {
        window.clearInterval(this.timer);
        this.remaining.set('');
        return;
      }
      this.remaining.set(left < 60 ? `${left} s` : `${Math.floor(left / 60)} min ${left % 60} s`);
    };

    window.clearInterval(this.timer);
    this.timer = window.setInterval(update, 1000);
    update();
    return true;
  }
}
