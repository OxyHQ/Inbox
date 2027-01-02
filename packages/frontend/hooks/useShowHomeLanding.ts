import { HOME_LANDING_TEST_ID, SIGNED_IN_HINT_KEY } from '@/constants/home-landing';
import { useOxy } from '@oxy.so/services/ui/client';
import { usePathname } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

const subscribe = () => () => {};

// The service worker keeps one public HTML document for offline navigation.
// Hydrate whichever page it served before applying the current URL and session.
function prerenderedLanding(signedOutHome: boolean): boolean {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return signedOutHome;
  const root = document.getElementById('root');
  if (!root?.firstElementChild) return signedOutHome;
  return root.querySelector(`[data-testid="${HOME_LANDING_TEST_ID}"]`) !== null;
}

function readSignedInHint(): boolean {
  try {
    return localStorage.getItem(SIGNED_IN_HINT_KEY) !== null;
  } catch {
    return false;
  }
}

/**
 * Whether `/` shows the public landing page instead of the mail workspace: on
 * the web, to anyone signed out. While the session is still resolving it shows
 * too (that is what the prerendered HTML holds), except in a browser that was
 * last signed in, which goes straight to the workspace.
 */
export function useShowHomeLanding(): boolean {
  const pathname = usePathname();
  const { isAuthenticated, isAuthResolved } = useOxy();
  const signedOutHome = Platform.OS === 'web' && pathname === '/' && !isAuthenticated;
  const showLanding = useSyncExternalStore(
    subscribe,
    () => signedOutHome && (isAuthResolved || !readSignedInHint()),
    () => prerenderedLanding(signedOutHome),
  );

  useEffect(() => {
    if (Platform.OS !== 'web' || !isAuthResolved) return;
    document.documentElement.removeAttribute('data-inbosh-app');
    try {
      if (isAuthenticated) localStorage.setItem(SIGNED_IN_HINT_KEY, '1');
      else localStorage.removeItem(SIGNED_IN_HINT_KEY);
    } catch {
      // Blocked storage: the landing may show for a moment before the mail.
    }
  }, [isAuthenticated, isAuthResolved]);

  return showLanding;
}
