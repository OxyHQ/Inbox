// The web's document font and element reset (plain CSS; a no-op on native).
import '../global.css';

import { Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import { Platform } from 'react-native';
import 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OxyProvider, useAccountColor, useOxy } from '@oxy.so/services/ui/client';
// Not on the lean client entry in Services 15.3.0.
import { TermsNoticeBanner } from '@oxy.so/services/ui';
import { toast } from '@oxy.so/bloom/toast';
import { ImageResolverProvider } from '@oxy.so/bloom/image-resolver';
import type { ImageResolver } from '@oxy.so/bloom/image-resolver';
import { BloomProvider } from '@oxy.so/bloom/provider';
import { INBOX_THEME_BOOTSTRAP } from '@/constants/theme-bootstrap';
import { INBOX_THEME_STORAGE } from '@/constants/theme-storage';
import { BloomScope } from '@oxy.so/bloom/appearance';
import { useNavigationTheme } from '@oxy.so/bloom/theme';
import type { ThemeMode } from '@oxy.so/bloom/theme';
import { OverlayInertBoundary, PortalProvider, PortalOutlet } from '@oxy.so/bloom/portal';
import { ConnectionStatusToasts } from '@oxy.so/bloom/connection-status';
import { createStickersClient } from '@oxy.so/stickers';
import { StickersProvider } from '@oxy.so/stickers/react';

import { QueryClientProvider } from '@tanstack/react-query';
import { followDeviceEnvironment, queryClient } from '@/hooks/queries/queryClient';
import { InboxAccountCache } from '@/components/InboxAccountCache';
import { useAccountCacheReady } from '@/hooks/useAccountCacheReady';
import { ThemeProvider as AppThemeProvider, useThemeContext } from '@/contexts/theme-context';
import { InboxPrefsProvider } from '@/contexts/inbox-prefs-context';
import { LocaleProvider, useTranslation } from '@/lib/i18n';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { useInboxSocket } from '@/hooks/useInboxSocket';
import { useMailboxPoll } from '@/hooks/queries/useMailboxes';
import { usePushRegistration } from '@/hooks/usePushRegistration';
import { useEmailPushNotifications } from '@/hooks/notifications/useEmailPushNotifications';
import { useForegroundNotificationHandler } from '@/hooks/notifications/useForegroundNotificationHandler';
import { useEmailStore } from '@/hooks/useEmail';
import { removeLegacyStorage } from '@/utils/removeLegacyStorage';
import { registerServiceWorker } from '@/utils/registerServiceWorker';
import { OXY_API_URL, OXY_CLIENT_ID, OXY_AUTH_REDIRECT_URI } from '@/constants/oxy';
import { configureLottieWeb } from '@/lib/lottieWeb';
import * as SplashScreen from 'expo-splash-screen';

configureLottieWeb();
followDeviceEnvironment();

SplashScreen.hideAsync().catch(() => {
  // Already hidden during a fast-refresh re-import.
});

// No `Head.Provider` here: expo-router mounts one, and a second one drops every
// `<Head>` tag from the exported HTML.
export default function RootLayout() {
  return (
    <ErrorBoundary>
      <AppThemeProvider>
        <ThemedRoot />
      </AppThemeProvider>
    </ErrorBoundary>
  );
}

function ThemedRoot() {
  const { themePreference } = useThemeContext();
  const themeMode = themePreference as ThemeMode;
  return (
    <BloomProvider
      mode={themeMode}
      ssrStyles="inline"
      prepaintTheme={INBOX_THEME_BOOTSTRAP}
      storage={INBOX_THEME_STORAGE}
      awaitHydration={false}
    >
      <BloomScope size="md">
        <RootLayoutContent />
      </BloomScope>
    </BloomProvider>
  );
}

function RootLayoutContent() {
  const navTheme = useNavigationTheme();

  // No KeyboardProvider here: OxyProvider mounts the one. A second one above it
  // took the native keyboard events, so every keyboard hook under OxyProvider read
  // a closed keyboard.
  //
  // The React Query client is Inbox's own (Services 15 keeps its data in
  // bloom-data and mounts none), above OxyProvider so the SDK's surfaces sit
  // inside it too. `InboxAccountCache` keeps it on the session's account.
  return (
    <QueryClientProvider client={queryClient}>
      {/* OxyProvider hosts the shared surface stack for Android sheets. It
          must see the same portal as the screens and the outlet below. */}
      <PortalProvider>
        <OxyProvider
          baseURL={OXY_API_URL}
          clientId={OXY_CLIENT_ID}
          authRedirectUri={OXY_AUTH_REDIRECT_URI}
        >
          <InboxAccountCache />
          <ScopedInboxPrefsProvider>
            <InboxMediaProvider>
              <LocaleProvider>
                <OverlayInertBoundary>
                  <ThemeProvider value={navTheme}>
                    <ConnectionStatusToasts />
                    <RootEffects />
                    <InboxTermsNotice />
                    <InboxNavigator />
                    <StatusBar style="auto" />
                  </ThemeProvider>
                </OverlayInertBoundary>
                <PortalOutlet />
              </LocaleProvider>
            </InboxMediaProvider>
          </ScopedInboxPrefsProvider>
        </OxyProvider>
      </PortalProvider>
    </QueryClientProvider>
  );
}

/** Sits above the navigator, so on native it has to clear the status bar itself. */
function InboxTermsNotice() {
  const { top } = useSafeAreaInsets();
  return <TermsNoticeBanner style={{ margin: 8, marginTop: 8 + top }} />;
}

/** The navigator and workspace exist once; private panel content owns its auth gate. */
function InboxNavigator() {
  return (
    <Stack screenOptions={{ contentStyle: { backgroundColor: 'transparent' } }}>
      <Stack.Screen name="(drawer)" options={{ headerShown: false }} />
      <Stack.Screen name="+not-found" options={{ headerShown: false }} />
    </Stack>
  );
}

function ScopedInboxPrefsProvider({ children }: { children: ReactNode }) {
  const { user, oxyServices, canUsePrivateApi } = useOxy();
  const isAccountCacheReady = useAccountCacheReady();
  const scope = user?.id ?? null;
  const accountReady = canUsePrivateApi && isAccountCacheReady;
  const http = oxyServices.http;

  // The selected mailbox and the email API belong to the account. Its cached
  // data is the account cache's to drop (`inboxAccountCache`); this is the
  // app's own state.
  const previousScope = useRef(scope);
  useLayoutEffect(() => {
    if (previousScope.current !== scope) {
      previousScope.current = scope;
      useEmailStore.getState().resetAccountScopedState();
    }
    // Mutation replay uses the active client; query hooks derive theirs from
    // SDK readiness synchronously and never wait for this store bridge.
    if (accountReady) useEmailStore.getState()._initApi(http);
    else useEmailStore.setState({ _api: null });
  }, [scope, accountReady, http]);

  return <InboxPrefsProvider scope={scope}>{children}</InboxPrefsProvider>;
}

function InboxMediaProvider({ children }: { children: ReactNode }) {
  const { oxyServices } = useOxy();
  const stickersClient = useMemo(() => createStickersClient(oxyServices), [oxyServices]);
  const resolve = useCallback<ImageResolver>(
    (id, variant) => oxyServices.assets.publicUrl(id, variant),
    [oxyServices],
  );
  return (
    <ImageResolverProvider value={resolve}>
      <StickersProvider client={stickersClient}>{children}</StickersProvider>
    </ImageResolverProvider>
  );
}

function RootEffects() {
  const { t } = useTranslation();
  const { canUsePrivateApi } = useOxy();

  // First: on SDK 58 a notification with no handler installed shows in the
  // foreground, so the handler goes in before anything can register for push.
  useForegroundNotificationHandler();
  // The colour is the Oxy account colour, applied to the Bloom theme above;
  // signed-out visitors keep Bloom's default.
  useAccountColor();
  useInboxSocket();
  useMailboxPoll();
  usePushRegistration();
  useEmailPushNotifications(canUsePrivateApi);
  useEffect(() => {
    void removeLegacyStorage();
  }, []);
  // Read at the moment an update is found, so the toast is in the language
  // the user has by then — without re-running the registration for it.
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  useEffect(() => {
    if (Platform.OS !== 'web') return;

    registerServiceWorker(() => {
      toast.info(tRef.current('inbox.toast.newVersionAvailable'));
    });
  }, []);

  return null;
}
