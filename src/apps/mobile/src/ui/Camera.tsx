import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Icon, Text } from './controls';
import { labeller, useLanguage } from './language';
import { radius, space } from './theme';

export type Capture =
  | { readonly kind: 'code'; readonly onCode: (text: string) => void }
  | { readonly kind: 'photo'; readonly onPhoto: (photo: { content: string; contentType: 'image/jpeg' }) => void };

const glass = '#F4F7F9';
const CORNERS: readonly ViewStyle[] = [
  { top: -2, left: -2, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: radius.control },
  { top: -2, right: -2, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: radius.control },
  { bottom: -2, left: -2, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: radius.control },
  { bottom: -2, right: -2, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: radius.control },
];
const night = '#0E1215';

/**
 * The phone's camera, full screen, for one purpose at a time: a QR code (a parking code, a site code, a badge) or a
 * picture (the evidence of a report). It asks for the permission when it opens and says so when it is refused, so the
 * typed entry beside every scan stays the way through (ADR-26). Nothing taken here is kept on the phone.
 */
export function CameraSheet({ visible, title, capture, onClose }: { visible: boolean; title: string; capture: Capture; onClose: () => void }) {
  const label = labeller(useLanguage());
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [denied, setDenied] = useState(false);
  const reading = useRef(false);
  const camera = useRef<CameraView>(null);

  useEffect(() => {
    if (!visible) return;
    reading.current = true;
    if (permission?.granted) return;
    void requestPermission().then(answer => setDenied(!answer.granted));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ask once each time the camera opens
  }, [visible]);

  async function takePicture() {
    const picture = await camera.current?.takePictureAsync({ base64: true, quality: 0.5 });
    if (capture.kind === 'photo' && picture?.base64) {
      capture.onPhoto({ content: picture.base64, contentType: 'image/jpeg' });
      onClose();
    }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: night }}>
        {permission?.granted && (
          <CameraView
            ref={camera}
            style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}
            barcodeScannerSettings={capture.kind === 'code' ? { barcodeTypes: ['qr'] } : undefined}
            onBarcodeScanned={capture.kind === 'code' ? ({ data }) => {
              if (!reading.current) return;
              reading.current = false;
              onClose();
              capture.onCode(data);
            } : undefined}
          />
        )}
        <View style={{ flex: 1, paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.lg, paddingHorizontal: space.lg, justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Pressable accessibilityRole="button" accessibilityLabel={label('Close the camera', 'أغلق الكاميرا')} onPress={onClose} hitSlop={8}
              style={{ width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(14, 18, 21, 0.55)' }}>
              <Icon name="close" color={glass} />
            </Pressable>
            <Text variant="heading" style={{ color: glass, flex: 1 }}>{title}</Text>
          </View>

          {denied ? (
            <View style={{ gap: space.md, padding: space.lg, borderRadius: radius.panel, backgroundColor: 'rgba(244, 247, 249, 0.08)' }}>
              <Icon name="camera-off-outline" size={32} color={glass} />
              <Text variant="bodyStrong" style={{ color: glass }}>{label('The camera is not allowed.', 'الكاميرا غير مسموح بها.')}</Text>
              <Text style={{ color: glass }}>
                {capture.kind === 'code'
                  ? label('Close this and type the code on the screen instead, or allow the camera in the phone settings.', 'أغلق هذه الشاشة واكتب الرمز بدلًا من ذلك، أو اسمح بالكاميرا من إعدادات الهاتف.')
                  : label('Allow the camera in the phone settings to attach a photo. The report can be sent without one.', 'اسمح بالكاميرا من إعدادات الهاتف لإرفاق صورة. يمكن إرسال البلاغ بدونها.')}
              </Text>
              <Button kind="secondary" label={label('Close', 'إغلاق')} onPress={onClose} />
            </View>
          ) : capture.kind === 'code' ? (
            <View style={{ alignSelf: 'center', width: 240, height: 240 }}>
              {CORNERS.map((corner, index) => <View key={index} style={[{ position: 'absolute', width: 34, height: 34, borderColor: glass }, corner]} />)}
            </View>
          ) : <View />}

          {capture.kind === 'code' ? (
            <Text style={{ color: glass, textAlign: 'center', alignSelf: 'center' }}>{label('Hold the code inside the frame.', 'ضع الرمز داخل الإطار.')}</Text>
          ) : (
            <Pressable accessibilityRole="button" accessibilityLabel={label('Take the photo', 'التقط الصورة')} disabled={!permission?.granted} onPress={() => void takePicture()}
              style={{ alignSelf: 'center', width: 76, height: 76, borderRadius: radius.pill, borderWidth: 4, borderColor: glass, alignItems: 'center', justifyContent: 'center', opacity: permission?.granted ? 1 : 0.4 }}>
              {({ pressed }) => <View style={{ width: pressed ? 54 : 60, height: pressed ? 54 : 60, borderRadius: radius.pill, backgroundColor: glass }} />}
            </Pressable>
          )}
        </View>
      </View>
    </Modal>
  );
}
