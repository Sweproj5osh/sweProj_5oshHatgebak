import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { driverError, type DriverClient } from '@5osh-hatgebak/shared-client/driver/driver-client';
import type { ScreenProps } from '../../registry';
import { Button, Empty, Field, labeller, List, Loading, Notice, Page, Plate, Row, Section, Sheet, space, Text, useLanguage, useRun } from '../../ui';
import { driverClient } from './driver-session';
import { PlateKeypad } from './PlateKeypad';

type Cars = Awaited<ReturnType<DriverClient['cars']>>;

export function CarsScreen({ token, language, focused }: ScreenProps) {
  const client = driverClient(token);
  const label = labeller(language);
  const { busy, notice, setNotice, run } = useRun(driverError);
  const [cars, setCars] = useState<Cars>();
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (focused && client) void run(async () => setCars(await client.cars()));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again each time the screen comes into view
  }, [focused]);

  if (!client) return <Page><Empty icon="lan-disconnect" title="Server address required." /></Page>;
  return (
    <Page onRefresh={() => void run(async () => setCars(await client.cars()))}>
      <Notice notice={notice} onDismiss={() => setNotice(undefined)} />
      {cars === undefined && busy && <Loading rows={2} />}
      {cars?.length === 0 && (
        <Empty icon="car-outline" title={label('No cars yet', 'لا توجد سيارات بعد')} body={label('Add your plate once and choose it each time you park.', 'أضف لوحتك مرة واحدة واخترها كلما ركنت.')}
          action={{ label: label('Add a car', 'أضف سيارة'), icon: 'plus', onPress: () => setAdding(true) }} />
      )}
      {cars && cars.length > 0 && (
        <Section title={label('Saved plates', 'اللوحات المحفوظة')} action={<Button kind="quiet" compact icon="plus" label={label('Add a car', 'أضف سيارة')} onPress={() => setAdding(true)} />}>
          <List>
            {cars.map(car => <Row key={car.carRef} title={<Plate plate={car.plate} />} />)}
          </List>
        </Section>
      )}
      <AddCar client={client} visible={adding} onClose={() => setAdding(false)} onSaved={async () => {
        setCars(await client.cars());
        setNotice({ tone: 'success', text: label('Car saved.', 'تم حفظ السيارة.') });
      }} />
    </Page>
  );
}

/** Saving a plate: typed, or tapped on the Egyptian plate keypad, with the plate drawn as it is typed. */
export function AddCar({ client, visible, onClose, onSaved }: { client: DriverClient; visible: boolean; onClose: () => void; onSaved: () => Promise<void> }) {
  const label = labeller(useLanguage());
  const { busy, notice, run } = useRun(driverError);
  const [plate, setPlate] = useState('');
  return (
    <Sheet visible={visible} title={label('Add a car', 'أضف سيارة')} onClose={onClose}>
      <View style={{ alignItems: 'center', minHeight: 96, justifyContent: 'center' }}>
        {plate.trim() ? <Plate plate={plate} size="large" /> : <Text tone="faint">{label('Your plate appears here as you type.', 'تظهر لوحتك هنا أثناء الكتابة.')}</Text>}
      </View>
      <Field label={label('Plate (Egyptian in Arabic, or Latin letters and digits)', 'اللوحة (مصرية بالعربية، أو حروف لاتينية وأرقام)')} autoCapitalize="characters" value={plate} onChangeText={setPlate} editable={!busy} />
      <PlateKeypad disabled={busy} onKey={text => setPlate(current => current + text)} onBackspace={() => setPlate(current => current.slice(0, -1))} />
      <Notice notice={notice} />
      <Button icon="content-save-outline" busy={busy} disabled={!plate.trim()} label={label('Save the car', 'احفظ السيارة')} onPress={() => void run(async () => {
        await client.saveCar(plate.trim());
        setPlate('');
        await onSaved();
        onClose();
      })} />
    </Sheet>
  );
}
