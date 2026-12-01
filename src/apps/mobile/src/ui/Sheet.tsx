import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton, Text } from './controls';
import { useLanguage } from './language';
import { radius, space, useTheme, WIDE } from './theme';

/**
 * A form or a detail over the page: from the bottom on a phone, a centred dialog on a wide browser. The back button and
 * a tap outside close it.
 */
export function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const theme = useTheme();
  const language = useLanguage();
  const insets = useSafeAreaInsets();
  const wide = useWindowDimensions().width >= WIDE;
  return (
    <Modal visible={visible} transparent animationType={wide ? 'fade' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: wide ? 'center' : 'flex-end', alignItems: wide ? 'center' : 'stretch', direction: language === 'ar' ? 'rtl' : 'ltr' }}>
        <Pressable accessibilityLabel={language === 'ar' ? 'إغلاق' : 'Close'} onPress={onClose} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: theme.backdrop }} />
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: theme.page,
            borderTopLeftRadius: radius.panel,
            borderTopRightRadius: radius.panel,
            borderBottomLeftRadius: wide ? radius.panel : 0,
            borderBottomRightRadius: wide ? radius.panel : 0,
            maxHeight: '92%',
            width: wide ? 560 : '100%',
            paddingBottom: wide ? space.lg : Math.max(insets.bottom, space.lg),
          }}
        >
          {!wide && <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: radius.pill, backgroundColor: theme.lineStrong, marginTop: space.sm }} />}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingStart: space.lg, paddingEnd: space.sm, paddingTop: space.sm }}>
            <Text variant="title" accessibilityRole="header" style={{ flex: 1 }}>{title}</Text>
            <IconButton icon="close" label={language === 'ar' ? 'إغلاق' : 'Close'} onPress={onClose} />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.lg }}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
  </Modal>
  );
}
