import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { environment } from '../environments/environment';
import { App } from './app';
import { routes } from './app.routes';
import { PRICE_CALCULATION_SERVICE } from './services/price-calculation.token';
import { CalculatePriceResponse } from './models/price-calculation.model';

describe('App', () => {
  const priceStub = {
    calculatePrice: () =>
      of<CalculatePriceResponse>({
        totalAmount: 0,
        weekendDiscount: false,
        promoCodeApplied: false,
        promoCodeDiscountAmount: null,
      }),
  };

  beforeEach(async () => {
    localStorage.removeItem('equipmentSettings');
    localStorage.removeItem('equipmentRental.pendingReservation.v1');
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(routes),
        { provide: PRICE_CALCULATION_SERVICE, useValue: priceStub },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render the rental form and build version through the router outlet', async () => {
    // Arrange
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    // Act
    await TestBed.inject(Router).navigateByUrl('/');
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectOne(environment.equipmentConfigUrl).flush([]);

    // Assert
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('router-outlet')).toBeTruthy();
    expect(compiled.querySelector('h1')?.textContent).toContain('Formularz wypożyczenia sprzętu');
    expect(compiled.querySelector('footer .build-version')?.textContent).toContain('Wersja: lokalny');
  });
});
