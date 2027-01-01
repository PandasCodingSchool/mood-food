'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { captureAttribution } from '@/lib/attribution';
import { loadPixel, PIXEL_ID, readConsent, saveConsent, type Consent } from '@/lib/pixel';

const OPEN_EVENT = 'mf-ad-consent-open';

/** Records where the visit came from, and asks before loading the Meta Pixel. */
export function AdConsent() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    captureAttribution();
    if (!PIXEL_ID) return;
    const consent = readConsent();
    if (consent === 'granted') loadPixel();
    setOpen(consent === null);
    const reopen = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, reopen);
    return () => window.removeEventListener(OPEN_EVENT, reopen);
  }, []);

  function choose(consent: Consent) {
    saveConsent(consent);
    setOpen(false);
  }

  if (!open) return null;
  return (
    <section className="consent" aria-label="Cookie choice">
      <p>
        May we use Meta&rsquo;s advertising cookies to see which of our ads bring people here? The site works the same
        either way. <Link href="/privacy#cookies">Details</Link>
      </p>
      <div className="consent-actions">
        <button className="consent-btn" onClick={() => choose('denied')}>
          No thanks
        </button>
        <button className="consent-btn" onClick={() => choose('granted')}>
          Allow
        </button>
      </div>
    </section>
  );
}

/** Footer control to change the choice later. */
export function CookieChoices() {
  if (!PIXEL_ID) return null;
  return (
    <button className="cookie-choices" onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}>
      Cookie choices
    </button>
  );
}
