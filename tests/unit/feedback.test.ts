/** Feedback and sharing links of the settings page (website appartri.unimplemented.fr). */
import { describe, expect, it } from 'vitest';
import { browserLabel, feedbackUrl, WEBSITE_URL } from '@/lib/feedback';

describe('feedback links', () => {
  it('open the website feedback page with the kind, version and browser only', () => {
    expect(WEBSITE_URL).toBe('https://appartri.unimplemented.fr/');
    expect(feedbackUrl('idea', { version: '0.15.1', browser: 'Firefox 140.0' })).toBe(
      'https://appartri.unimplemented.fr/feedback/?type=idea&version=0.15.1&browser=Firefox+140.0',
    );
    expect(feedbackUrl('bug', { version: '0.15.1' })).toBe('https://appartri.unimplemented.fr/feedback/?type=bug&version=0.15.1');
  });

  it('names the browser from its user agent', () => {
    expect(browserLabel('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe('Firefox 140.0');
    expect(browserLabel('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')).toBe('Edge 131.0.0.0');
    expect(browserLabel('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36')).toBe('Chrome 131.0.0.0');
    expect(browserLabel('curl/8')).toBe('');
  });
});
