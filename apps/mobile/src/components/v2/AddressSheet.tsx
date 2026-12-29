// "Deliver to": the address row (Home, where to order) and the sheet to change it (also checkout's).
import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { space } from '@moodfood/tokens';
import { Icon, Radio, Surface, Text, useTheme } from '@moodfood/ui';
import type { SwiggyAddress } from '../../services/address';

/** Bottom sheet listing the Swiggy addresses, the current one checked. */
export function AddressSheet({
  visible, addresses, currentId, onSelect, onClose, onRefresh, refreshing,
}: {
  visible: boolean;
  addresses: SwiggyAddress[];
  currentId: string | null | undefined;
  onSelect: (a: SwiggyAddress) => void;
  onClose: () => void;
  /** Ask Swiggy again (an address added in the Swiggy app since). */
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  const { bottom } = useSafeAreaInsets();
  const { colors } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' }} onPress={onClose} accessibilityLabel="Close address picker" />
      <Surface kind="solid" radius={28} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '75%', paddingHorizontal: 16, paddingTop: 20, paddingBottom: 24 + bottom, gap: 8, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
          <Text variant="title19" style={{ flex: 1 }} accessibilityRole="header">Deliver to</Text>
          {onRefresh ? (
            <Pressable onPress={onRefresh} disabled={refreshing} hitSlop={10} accessibilityRole="button" accessibilityLabel="Refresh addresses from Swiggy" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {refreshing ? <ActivityIndicator size="small" color={colors.accText} /> : <Icon name="refresh" size={18} tone="accText" />}
              <Text variant="button13" tone="accText">Refresh</Text>
            </Pressable>
          ) : null}
        </View>
        {addresses.length === 0 ? (
          <Text variant="body13" tone="ink2" style={{ paddingVertical: 12 }}>
            No saved addresses on Swiggy yet. Add one in the Swiggy app, then tap Refresh.
          </Text>
        ) : (
          <ScrollView contentContainerStyle={{ gap: 8 }} showsVerticalScrollIndicator={false}>
            {addresses.map((a) => (
              <Pressable key={a.id} onPress={() => onSelect(a)} accessibilityRole="radio" accessibilityState={{ selected: a.id === currentId }} accessibilityLabel={`${a.label}, ${a.line}`}>
                <Surface kind="tint" radius={18} style={{ padding: 14, flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                  <Icon name={iconFor(a.label)} size={20} tone="ink2" />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong14">{a.label}</Text>
                    <Text variant="caption12" tone="ink2" numberOfLines={2} style={{ marginTop: 2 }}>{a.line}</Text>
                  </View>
                  <Radio selected={a.id === currentId} />
                </Surface>
              </Pressable>
            ))}
          </ScrollView>
        )}
      </Surface>
    </Modal>
  );
}

/** Compact "📍 Home · 12th Main, Indiranagar ▾" row; tap to change. */
export function AddressRow({ address, loading, onPress, style }: { address: SwiggyAddress | null; loading?: boolean; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={address ? `Delivering to ${address.label}, ${address.line}. Change address.` : 'Choose a delivery address'}
      style={[{ paddingHorizontal: space.gutter, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 }, style]}
    >
      <Icon name="location_on" size={18} tone="accText" filled />
      {address ? (
        <Text variant="caption13" numberOfLines={1} style={{ flexShrink: 1 }}>
          <Text variant="caption13" style={{ fontFamily: 'Geist_600SemiBold' }}>{address.label}</Text>
          {address.line ? ` · ${address.line}` : ''}
        </Text>
      ) : (
        <Text variant="caption13" tone="ink2">{loading ? 'Finding your address…' : 'Choose a delivery address'}</Text>
      )}
      <Icon name="expand_more" size={18} tone="ink2" />
    </Pressable>
  );
}

function iconFor(label: string) {
  const l = label.toLowerCase();
  return l.includes('home') ? 'home' : l.includes('work') || l.includes('office') ? 'work' : 'location_on';
}
