/**
 * Which ad or link brought this visit: the landing URL's utm_* parameters, kept for this tab
 * only (sessionStorage) and sent with a waitlist sign-up.
 */
const KEY = 'mf-utm';
const FIELDS = {
  utm_source: 'utmSource',
  utm_medium: 'utmMedium',
  utm_campaign: 'utmCampaign',
  utm_content: 'utmContent',
} as const;

export type Attribution = Partial<Record<(typeof FIELDS)[keyof typeof FIELDS], string>>;

function fromUrl(): Attribution {
  const params = new URLSearchParams(window.location.search);
  const found: Attribution = {};
  for (const [param, field] of Object.entries(FIELDS)) {
    const value = params.get(param)?.trim().slice(0, 100);
    if (value) found[field] = value;
  }
  return found;
}

/** Call on page load. A later tagged link replaces the earlier one. */
export function captureAttribution(): void {
  const found = fromUrl();
  if (Object.keys(found).length === 0) return;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(found));
  } catch {
    // Storage blocked: the URL is still read at sign-up time.
  }
}

export function readAttribution(): Attribution {
  const current = fromUrl();
  if (Object.keys(current).length > 0) return current;
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Attribution;
  } catch {
    return {};
  }
}
