import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of, throwError } from 'rxjs';
import { provideRouter, Router } from '@angular/router';
import { EquipmentRentalFormComponent } from './equipment-rental-form.component';
import { createDraft } from '../../models/reservation-draft.fixture';
import { ReservationOtpService } from '../../services/reservation-otp.service';
import { ReservationDraftService } from '../../services/reservation-draft.service';
import { SettingsService, EquipmentCategory, EquipmentSetting } from '../../services/settings.service';
import { PRICE_CALCULATION_SERVICE } from '../../services/price-calculation.token';
import { PromoCodeService } from '../../services/promo-code.service';
import { RentalFormStateService } from '../../services/rental-form-state.service';

const RETURN_DATE_ERROR = 'Data zwrotu musi być późniejsza niż data odbioru';
const PAST_PICKUP_ERROR = 'Data odbioru nie może być w przeszłości';

const equipmentItems: EquipmentSetting[] = [
  { id: 'czekan', displayName: 'Czekan', category: EquipmentCategory.Czekan, pricePerDay: 10 },
];

interface RentalPeriod {
  pickupDayOffset: number;
  pickupHour: string | Date;
  returnDayOffset: number;
  returnHour: string | Date;
}

describe('EquipmentRentalFormComponent date validation', () => {
  let component: EquipmentRentalFormComponent;
  let otpMock: jasmine.SpyObj<ReservationOtpService>;
  let draftsMock: jasmine.SpyObj<ReservationDraftService>;

  beforeEach(async () => {
    localStorage.removeItem('equipmentRental.pendingReservation.v1');
    otpMock = jasmine.createSpyObj<ReservationOtpService>('ReservationOtpService', ['policy', 'request']);
    otpMock.policy.and.returnValue(of({
      codeLifetimeSeconds: 600, draftLifetimeSeconds: 1800, ticketLifetimeSeconds: 1800,
      resendCooldownSeconds: 60, maxAttempts: 5, maxSendsPerWindow: 6,
      sendWindowSeconds: 3600, ipRequestsPerWindow: 120, ipWindowSeconds: 60, policyCacheSeconds: 60,
    }));
    otpMock.request.and.returnValue(of({
      challenge: 'test-challenge', codeExpiresAtUtc: new Date(Date.now() + 600000).toISOString(),
      draftExpiresAtUtc: new Date(Date.now() + 1800000).toISOString(),
    }));
    draftsMock = jasmine.createSpyObj<ReservationDraftService>('ReservationDraftService', ['read', 'save']);
    draftsMock.read.and.returnValue(null);

    await TestBed.configureTestingModule({
      imports: [EquipmentRentalFormComponent],
      providers: [
        RentalFormStateService,
        provideRouter([]),
        { provide: ReservationOtpService, useValue: otpMock },
        { provide: ReservationDraftService, useValue: draftsMock },
        {
          provide: SettingsService,
          useValue: {
            equipmentItems,
            loadEquipmentItems: () => of(equipmentItems),
          },
        },
        {
          provide: PRICE_CALCULATION_SERVICE,
          useValue: { calculatePrice: () => of(null) },
        },
        {
          provide: PromoCodeService,
          useValue: { resolvePromoCode: () => of(null), removeFromCache: () => undefined },
        },
      ],
    })
      .overrideComponent(EquipmentRentalFormComponent, { set: { template: '', styles: [] } })
      .compileComponents();

    const fixture = TestBed.createComponent(EquipmentRentalFormComponent);
    component = fixture.componentInstance;
    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    fixture.detectChanges();
    fillRequiredPersonalFields(component);
    component.equipmentArray.at(0).get('quantity')!.setValue(1);
  });

  const validPeriods: [string, RentalPeriod][] = [
    [
      'same calendar day and pickup hour is before return hour',
      { pickupDayOffset: 1, pickupHour: '10:00', returnDayOffset: 1, returnHour: '18:00' },
    ],
    [
      'same calendar day today and pickup hour is before return hour',
      { pickupDayOffset: 0, pickupHour: '10:00', returnDayOffset: 0, returnHour: '18:00' },
    ],
    [
      'return is next day even when return hour is earlier',
      { pickupDayOffset: 1, pickupHour: '16:00', returnDayOffset: 2, returnHour: '10:00' },
    ],
    [
      'hours come from Date values used by the timepicker',
      { pickupDayOffset: 1, pickupHour: hourDate(10, 0), returnDayOffset: 1, returnHour: hourDate(10, 30) },
    ],
  ];

  validPeriods.forEach(([condition, period]) => {
    it(`onSubmit_StartsEmailVerification_WhenReturnDateTimeIsAfterPickupDateTime and ${condition}`, () => {
      // Arrange
      setRentalPeriod(component, period);

      // Act
      component.onSubmit();

      // Assert
      expect(otpMock.request).toHaveBeenCalledTimes(1);
      expect(draftsMock.save).toHaveBeenCalledTimes(1);
      const { payload, draftKey } = draftsMock.save.calls.mostRecent().args[0];
      expect(otpMock.request).toHaveBeenCalledWith(payload.email, draftKey);
      expect(payload.equipment).toEqual([{ type: 'Czekan', quantity: 1, comments: null }]);
      expect(payload.peselOrdId).toBe('12345678901');
      expect(payload.pickupDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(payload.pickupHour).toMatch(/^\d{2}:\d{2}:00$/);
      expect(payload.returnHour).toMatch(/^\d{2}:\d{2}:00$/);
      expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith(['/potwierdzenie']);
      expect(component.feedbackMessage()).toBe('');
    });
  });

  it('prevents another OTP request during the email limit window', () => {
    // Arrange
    setRentalPeriod(component, validPeriods[0][1]);
    otpMock.request.and.returnValue(throwError(() => ({ status: 429, headers: { get: () => '2045' } })));

    // Act
    component.onSubmit();
    component.onSubmit();

    // Assert
    expect(component.sendRetry.remaining()).toBe('34 min 5 s');
    expect(otpMock.request).toHaveBeenCalledTimes(1);
    expect(draftsMock.save).not.toHaveBeenCalled();
  });

  const invalidPeriods: [string, RentalPeriod][] = [
    [
      'same calendar day and hours are equal',
      { pickupDayOffset: 1, pickupHour: '16:00', returnDayOffset: 1, returnHour: '16:00' },
    ],
    [
      'same calendar day and pickup hour is after return hour',
      { pickupDayOffset: 1, pickupHour: '18:00', returnDayOffset: 1, returnHour: '10:00' },
    ],
    [
      'return calendar day is before pickup day',
      { pickupDayOffset: 2, pickupHour: '10:00', returnDayOffset: 1, returnHour: '18:00' },
    ],
    [
      'Date hours on the same day are equal',
      { pickupDayOffset: 1, pickupHour: hourDate(16, 0), returnDayOffset: 1, returnHour: hourDate(16, 0) },
    ],
  ];

  invalidPeriods.forEach(([condition, period]) => {
    it(`onSubmit_ShowsReturnDateError_WhenReturnDateTimeIsNotAfterPickupDateTime and ${condition}`, () => {
      // Arrange
      setRentalPeriod(component, period);

      // Act
      component.onSubmit();

      // Assert
      expect(otpMock.request).not.toHaveBeenCalled();
      expect(component.feedbackMessage()).toBe(RETURN_DATE_ERROR);
      expect(component.feedbackType()).toBe('error');
    });
  });

  it('redirects an unfinished local draft to the code screen', () => {
    draftsMock.read.and.returnValue(createDraft());
    component.ngOnInit();
    expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith(['/potwierdzenie']);
  });

  it('onSubmit_DoesNotSubmit_WhenConsentIsNotSelected', () => {
    // Arrange
    setRentalPeriod(component, {
      pickupDayOffset: 1,
      pickupHour: '10:00',
      returnDayOffset: 1,
      returnHour: '18:00',
    });
    component.rentalForm.patchValue({ consent: false });

    // Act
    component.onSubmit();

    // Assert
    expect(otpMock.request).not.toHaveBeenCalled();
    expect(component.isConsentAccepted()).toBeFalse();
  });

  it('onSubmit_ShowsPastPickupError_WhenPickupDateIsBeforeToday', () => {
    // Arrange
    setRentalPeriod(component, {
      pickupDayOffset: -1,
      pickupHour: '10:00',
      returnDayOffset: 1,
      returnHour: '18:00',
    });

    // Act
    component.onSubmit();

    // Assert
    expect(otpMock.request).not.toHaveBeenCalled();
    expect(component.feedbackMessage()).toBe(PAST_PICKUP_ERROR);
  });
});

describe('EquipmentRentalFormComponent submit button', () => {
  let component: EquipmentRentalFormComponent;
  let fixture: ReturnType<typeof TestBed.createComponent<EquipmentRentalFormComponent>>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EquipmentRentalFormComponent],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        RentalFormStateService,
        {
          provide: ReservationDraftService,
          useValue: {
            read: () => null,
          },
        },
        { provide: ReservationOtpService, useValue: { policy: () => of({}) } },
        {
          provide: SettingsService,
          useValue: {
            equipmentItems,
            loadEquipmentItems: () => of(equipmentItems),
          },
        },
        {
          provide: PRICE_CALCULATION_SERVICE,
          useValue: { calculatePrice: () => of(null) },
        },
        {
          provide: PromoCodeService,
          useValue: { resolvePromoCode: () => of(null), removeFromCache: () => undefined },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(EquipmentRentalFormComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('submitButton_IsInactive_WhenConsentIsNotSelected', () => {
    // Arrange
    const submitButton = submitButtonElement(fixture);

    // Assert
    expect(submitButton.disabled).toBeTrue();
    expect(component.isConsentAccepted()).toBeFalse();
  });

  it('submitButton_IsActive_WhenConsentIsSelected', () => {
    // Arrange
    component.rentalForm.patchValue({ consent: true });

    // Act
    fixture.detectChanges();

    // Assert
    expect(submitButtonElement(fixture).disabled).toBeFalse();
    expect(component.isConsentAccepted()).toBeTrue();
  });
});

function submitButtonElement(
  fixture: ReturnType<typeof TestBed.createComponent<EquipmentRentalFormComponent>>,
): HTMLButtonElement {
  const button = fixture.nativeElement.querySelector('button[type="submit"]');
  if (!button) {
    throw new Error('Submit button was not rendered');
  }

  return button;
}

function fillRequiredPersonalFields(component: EquipmentRentalFormComponent): void {
  component.rentalForm.patchValue({
    name: 'Jan',
    surname: 'Kowalski',
    peselOrdId: '12345678901',
    phone: '123456789',
    email: 'jan@example.com',
    address: 'Kraków',
    consent: true,
  });
}

function setRentalPeriod(component: EquipmentRentalFormComponent, period: RentalPeriod): void {
  component.rentalForm.patchValue({
    pickupDate: dateFromToday(period.pickupDayOffset),
    pickupHour: period.pickupHour,
    returnDate: dateFromToday(period.returnDayOffset),
    returnHour: period.returnHour,
  });
}

function dateFromToday(dayOffset: number): Date {
  const date = new Date();
  date.setDate(date.getDate() + dayOffset);
  date.setHours(0, 0, 0, 0);
  return date;
}

function hourDate(hours: number, minutes: number): Date {
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date;
}
