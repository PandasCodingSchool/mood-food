// 6-digit code entry: visible boxes under one transparent TextInput that covers them, so paste and
// SMS/email one-time-code autofill work through textContentType/autoComplete.
// The input itself takes the tap (not a 1×1 hidden one focused from code): on Android, closing the keyboard
// with back or a tap elsewhere leaves the input focused, and focus() on a focused input never reopens it,
// while a tap on the native field always does.
import { forwardRef, useImperativeHandle, useRef } from 'react';
import { Keyboard, Platform, StyleSheet, TextInput, View } from 'react-native';
import { space } from '@moodfood/tokens';
import { OtpBox } from '@moodfood/ui';

export const CODE_LENGTH = 6;

export const CodeInput = forwardRef<TextInput, { value: string; onChange: (code: string) => void; sms?: boolean }>(
  function CodeInput({ value, onChange, sms }, ref) {
    const input = useRef<TextInput>(null);
    useImperativeHandle(ref, () => input.current as TextInput, []);
    // A tap on an already focused input whose keyboard was dismissed: blur and refocus so it comes back.
    const reopen = () => {
      const el = input.current;
      if (!el?.isFocused() || Keyboard.isVisible()) return;
      el.blur();
      requestAnimationFrame(() => el.focus());
    };
    return (
      <View style={{ marginHorizontal: space.gutter, marginTop: 10 }}>
        <View style={{ flexDirection: 'row', gap: 8 }} pointerEvents="none" importantForAccessibility="no-hide-descendants">
          {Array.from({ length: CODE_LENGTH }, (_, k) => (
            <OtpBox key={k} digit={value[k]} state={value.length > k ? 'filled' : value.length === k ? 'active' : 'empty'} />
          ))}
        </View>
        <TextInput
          ref={input}
          value={value}
          onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, CODE_LENGTH))}
          onPressIn={Platform.OS === 'android' ? reopen : undefined}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete={sms ? 'sms-otp' : 'one-time-code'}
          maxLength={CODE_LENGTH}
          caretHidden
          accessibilityLabel="Enter verification code"
          // Fully transparent but still a real, tappable field over the boxes (opacity 0 can drop touches on some devices).
          style={[StyleSheet.absoluteFill, { opacity: 0.011, color: 'transparent', fontSize: 1 }]}
        />
      </View>
    );
  },
);
