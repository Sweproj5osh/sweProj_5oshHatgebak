import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { screens, type Language, type Mode } from './registry';
import { Button, styles } from './controls';
import { SignIn, type Session } from './SignIn';
import { DriverPreview } from './features/driver/DriverHome';
import { serverAddress } from './server-address';

const web = Platform.OS === 'web';
const homeScreens = screens.filter(screen => screen.key === screen.role + '-home');

export function App() {
  const [language, setLanguage] = useState<Language>('en');
  const [mode, setMode] = useState<Mode | undefined>(web ? 'committee' : undefined);
  const [session, setSession] = useState<Session>();
  const [preview, setPreview] = useState(false);
  const [selected, select] = useState<string>();
  const arabic = language === 'ar';
  const address = serverAddress();
  const canPreview = __DEV__ && !web && mode === 'driver';
  const httpsAddress = address?.startsWith('https://') ? address : undefined;
  const available = screens.filter(screen => screen.role === session?.mode);
  const current = available.find(screen => screen.key === selected) ?? available[0];
  const reset = () => {
    setSession(undefined);
    setPreview(false);
    select(undefined);
    setMode(web ? 'committee' : undefined);
  };
  return <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    <StatusBar style="dark" />
    <View style={[styles.card, { direction: arabic ? 'rtl' : 'ltr' }]}>
      <View style={styles.bar}>
        <Text style={styles.brand}>5osh Hatgebak</Text>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setLanguage(arabic ? 'en' : 'ar')}>
          <Text style={styles.link}>{arabic ? 'English' : 'العربية'}</Text>
        </Pressable>
      </View>
      {canPreview && preview ? <>
        <DriverPreview language={language} />
        <Button label={arabic ? 'الرجوع' : 'Back'} onPress={reset} />
      </> : session && current ? <>
        <Text accessibilityRole="header" style={styles.heading}>{current.title[language]}</Text>
        {available.filter(screen => screen !== current).map(screen =>
          <Button key={screen.key} label={screen.title[language]} onPress={() => select(screen.key)} />)}
        <current.component language={language} token={session.token} />
        <Button label={arabic ? 'تسجيل الخروج' : 'Sign out'} onPress={reset} />
      </> : mode === undefined ? <>
        <Text accessibilityRole="header" style={styles.heading}>{arabic ? 'اختر دورك' : 'Choose your role'}</Text>
        {homeScreens.map(screen => <Button key={screen.key} label={screen.title[language]} onPress={() => setMode(screen.role)} />)}
      </> : <>
        <Text accessibilityRole="header" style={styles.heading}>{homeScreens.find(screen => screen.role === mode)?.title[language]}</Text>
        {(httpsAddress || canPreview) ? <SignIn key={mode} address={httpsAddress} mode={mode} arabic={arabic}
          onSession={setSession} onDriverPreview={canPreview ? () => setPreview(true) : undefined} />
          : <Text>{arabic ? 'اضبط عنوان الخادم الآمن في EXPO_PUBLIC_API_URL لتسجيل الدخول.' : 'Set EXPO_PUBLIC_API_URL to your HTTPS server address to sign in.'}</Text>}
        {!web && <Button label={arabic ? 'الرجوع' : 'Back'} onPress={reset} />}
      </>}
    </View>
  </ScrollView>;
}
