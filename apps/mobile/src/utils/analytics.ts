import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { API_BASE_URL, getHeaders } from '../services/apiBase';

/** One id per app launch, so funnels can follow a session (docs/analytics-events.md). */
const SESSION_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Sent with every event; a caller's own properties win. */
const BASE_PROPERTIES = {
  session_id: SESSION_ID,
  app_version: Constants.expoConfig?.version ?? null,
  platform: Platform.OS,
};

/** Event names are object_action snake_case (e.g. `mood_checkin_saved`); the API rejects anything else. */
export async function trackEvent(
  eventName: string,
  properties?: Record<string, unknown>,
): Promise<void> {
  try {
    await fetch(`${API_BASE_URL}/analytics`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify({ event: eventName, properties: { ...BASE_PROPERTIES, ...properties } }),
    });
  } catch {
    // Analytics should never crash the app
  }
}
