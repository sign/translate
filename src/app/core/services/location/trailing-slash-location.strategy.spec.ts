import {TestBed} from '@angular/core/testing';
import {APP_BASE_HREF} from '@angular/common';
import {TrailingSlashLocationStrategy} from './trailing-slash-location.strategy';

describe('TrailingSlashLocationStrategy', () => {
  let strategy: TrailingSlashLocationStrategy;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [TrailingSlashLocationStrategy, {provide: APP_BASE_HREF, useValue: '/sign/translate/'}],
    });
    strategy = TestBed.inject(TrailingSlashLocationStrategy);
  });

  it('adds a trailing slash to route paths', () => {
    expect(strategy.prepareExternalUrl('/legal/privacy')).toBe('/sign/translate/legal/privacy/');
  });

  it('keeps query and fragment after the slash', () => {
    expect(strategy.prepareExternalUrl('/about/contribute?lang=en#x')).toBe(
      '/sign/translate/about/contribute/?lang=en#x'
    );
  });

  it('leaves the root untouched', () => {
    expect(strategy.prepareExternalUrl('/')).toBe('/sign/translate/');
    expect(strategy.prepareExternalUrl('?lang=en')).toBe('/sign/translate/?lang=en');
  });
});
