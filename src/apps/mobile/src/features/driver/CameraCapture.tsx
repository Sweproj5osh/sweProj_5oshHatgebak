import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRef, useState } from 'react';
import { Text } from 'react-native';
import { Button } from '../../controls';
import type { Language } from '../../registry';

type Capture =
  | { readonly kind: 'code'; readonly onCode: (text: string) => void }
  | { readonly kind: 'photo'; readonly onPhoto: (photo: { content: string; contentType: 'image/jpeg' }) => void };

/**
 * The phone's camera for one purpose at a time: a QR code (the badge) or a picture (the evidence of a report). Asks
 * for the permission when first opened and says so when it is denied, so the manual entry beside it stays the way
 * through (ADR-26). Nothing taken here is kept on the phone: the picture goes straight to the caller.
 */
export function CameraCapture({ capture, language, disabled = false }: { capture: Capture; language: Language; disabled?: boolean }) {
  const label = (english: string, arabic: string) => (language === 'ar' ? arabic : english);
  const [open, setOpen] = useState(false);
  const [denied, setDenied] = useState(false);
  const camera = useRef<CameraView>(null);
  const reading = useRef(false);
  const [permission, requestPermission] = useCameraPermissions();

  async function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    const granted = permission?.granted || (await requestPermission()).granted;
    setDenied(!granted);
    reading.current = true;
    setOpen(granted);
  }

  async function takePicture() {
    const picture = await camera.current?.takePictureAsync({ base64: true, quality: 0.5 });
    if (capture.kind === 'photo' && picture?.base64) {
      capture.onPhoto({ content: picture.base64, contentType: 'image/jpeg' });
      setOpen(false);
    }
  }

  const openLabel = capture.kind === 'code' ? label('Scan the badge', 'امسح الشارة') : label('Take a photo', 'التقط صورة');
  return (
    <>
      <Button label={open ? label('Hide camera', 'أخف الكاميرا') : openLabel} disabled={disabled} onPress={() => void toggle()} />
      {denied && <Text>{label('Camera permission denied. Enter the value below.', 'تم رفض إذن الكاميرا. أدخل القيمة أدناه.')}</Text>}
      {open && capture.kind === 'code' && (
        <CameraView style={{ height: 240 }} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={({ data }) => {
          if (!reading.current) return;
          reading.current = false;
          setOpen(false);
          capture.onCode(data);
        }} />
      )}
      {open && capture.kind === 'photo' && (
        <>
          <CameraView ref={camera} style={{ height: 240 }} />
          <Button label={label('Use this picture', 'استخدم هذه الصورة')} disabled={disabled} onPress={() => void takePicture()} />
        </>
      )}
    </>
  );
}
