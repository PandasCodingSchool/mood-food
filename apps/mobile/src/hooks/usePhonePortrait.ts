// Phones stay in portrait (the screens are designed for it); tablets and unfolded foldables rotate freely.
// Done at runtime instead of app.json "orientation": a manifest lock is what Play flags ("remove resizability and
// orientation restrictions"), and Android 16 ignores it on large screens anyway. Re-checked when the window changes
// size, so a foldable unlocks when opened and locks again when folded.
import { useEffect } from 'react';
import { Platform, useWindowDimensions } from 'react-native';

/** Android's large-screen line (smallest width in dp), as WebAppFrame's centred column. */
const LARGE_SCREEN_DP = 600;

export function usePhonePortrait(): void {
  const { width, height } = useWindowDimensions();
  const phone = Math.min(width, height) < LARGE_SCREEN_DP;
  useEffect(() => {
    if (Platform.OS === 'web') return;
    void import('expo-screen-orientation')
      .then((S) => (phone ? S.lockAsync(S.OrientationLock.PORTRAIT_UP) : S.unlockAsync()))
      .catch(() => undefined); // never worth a crash
  }, [phone]);
}
