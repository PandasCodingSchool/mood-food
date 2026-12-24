/**
 * Meta Pixel, loaded only after the visitor allows it. Without NEXT_PUBLIC_META_PIXEL_ID
 * nothing loads and no consent banner shows.
 */
export const PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID ?? '';

export type Consent = 'granted' | 'denied';

const KEY = 'mf-ad-consent';

type Fbq = {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  loaded: boolean;
  version: string;
  push: Fbq;
};

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

export function readConsent(): Consent | null {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'granted' || value === 'denied' ? value : null;
  } catch {
    return null;
  }
}

export function saveConsent(consent: Consent): void {
  try {
    localStorage.setItem(KEY, consent);
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
  if (consent === 'granted') loadPixel();
  window.fbq?.('consent', consent === 'granted' ? 'grant' : 'revoke');
}

/** Meta's standard loader snippet, written out. Safe to call more than once. */
export function loadPixel(): void {
  if (!PIXEL_ID || window.fbq) return;
  const fbq = ((...args: unknown[]) => {
    if (fbq.callMethod) fbq.callMethod(...args);
    else fbq.queue.push(args);
  }) as Fbq;
  fbq.queue = [];
  fbq.loaded = true;
  fbq.version = '2.0';
  fbq.push = fbq;
  window.fbq = fbq;
  window._fbq = fbq;

  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://connect.facebook.net/en_US/fbevents.js';
  document.head.appendChild(script);

  // No automatic collection of button clicks or page metadata: only what we send.
  fbq('set', 'autoConfig', false, PIXEL_ID);
  fbq('init', PIXEL_ID);
  fbq('track', 'PageView');
}

/** A completed waitlist sign-up. Carries no name, email or city. */
export function trackLead(): void {
  if (readConsent() === 'granted') window.fbq?.('track', 'Lead');
}
