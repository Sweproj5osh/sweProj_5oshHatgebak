// One file per weight, so only the four weights the app uses are bundled.
import { IBMPlexSansArabic_400Regular } from '@expo-google-fonts/ibm-plex-sans-arabic/400Regular';
import { IBMPlexSansArabic_500Medium } from '@expo-google-fonts/ibm-plex-sans-arabic/500Medium';
import { IBMPlexSansArabic_600SemiBold } from '@expo-google-fonts/ibm-plex-sans-arabic/600SemiBold';
import { IBMPlexSansArabic_700Bold } from '@expo-google-fonts/ibm-plex-sans-arabic/700Bold';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { BackHandler, Platform, ScrollView, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { DRIVER_PREVIEW_TOKEN } from './features/driver/driver-session';
import type { Mode } from './registry';
import { serverAddress } from './server-address';
import { SignIn, type Session, ALL_ROLES_ON_WEB } from './SignIn';
import { Button, labeller, LanguageContext, Notice, space, useTheme, type Language } from './ui';
import { LanguageSwitch, Welcome } from './Welcome';
import { Workspace } from './Workspace';

/** On the web the committee signs in straight away (ADR-25), unless every role is allowed there for a presentation. */
const web = Platform.OS === 'web' && !ALL_ROLES_ON_WEB;

export function App() {
  const [fontsLoaded] = useFonts({ IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_600SemiBold, IBMPlexSansArabic_700Bold });
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      {fontsLoaded && <Shell />}
    </SafeAreaProvider>
  );
}

function Shell() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [language, setLanguage] = useState<Language>('en');
  const [mode, setMode] = useState<Mode | undefined>(web ? 'committee' : undefined);
  const [session, setSession] = useState<Session>();
  const label = labeller(language);
  const address = serverAddress();
  const canPreview = __DEV__ && Platform.OS !== 'web' && mode === 'driver';
  const httpsAddress = address?.startsWith('https://') ? address : undefined;
  const toggleLanguage = () => setLanguage(language === 'ar' ? 'en' : 'ar');
  const reset = () => {
    setSession(undefined);
    setMode(web ? 'committee' : undefined);
  };

  useEffect(() => {
    if (session || mode === undefined || web) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setMode(undefined);
      return true;
    });
    return () => subscription.remove();
  }, [session, mode]);

  return (
    <LanguageContext.Provider value={language}>
      <View style={{ flex: 1, backgroundColor: theme.page, direction: language === 'ar' ? 'rtl' : 'ltr' }}>
        {session ? (
          <Workspace key={session.token} session={session} onSignOut={reset} onToggleLanguage={toggleLanguage} />
        ) : (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: space.lg, paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.xl }}>
            <View style={{ width: '100%', maxWidth: 480, alignSelf: 'center', gap: space.xl }}>
              {mode === undefined ? (
                <Welcome onChoose={setMode} onToggleLanguage={toggleLanguage} />
              ) : (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    {web ? <View /> : <Button kind="quiet" compact icon={language === 'ar' ? 'arrow-forward' : 'arrow-back'} label={label('Back', 'رجوع')} onPress={reset} />}
                    <LanguageSwitch onToggle={toggleLanguage} />
                  </View>
                  {httpsAddress || canPreview ? (
                    <SignIn key={mode} address={httpsAddress} mode={mode} onSession={setSession}
                      onDriverPreview={canPreview ? () => setSession({ mode: 'driver', token: DRIVER_PREVIEW_TOKEN, preview: true }) : undefined} />
                  ) : (
                    <Notice notice={{ tone: 'info', text: label('Set EXPO_PUBLIC_API_URL to your HTTPS server address to sign in.', 'اضبط عنوان الخادم الآمن في EXPO_PUBLIC_API_URL لتسجيل الدخول.') }} />
                  )}
                </>
              )}
            </View>
          </ScrollView>
        )}
      </View>
    </LanguageContext.Provider>
  );
}
