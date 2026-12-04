import { HomeLanding } from '@/components/HomeLanding';
import { MailboxShell } from '@/components/MailboxShell';
import { InboxSettingsProvider } from '@/components/settings/InboxSettings';
import { SearchFocusProvider } from '@/contexts/search-focus-context';
import { SearchSessionProvider } from '@/contexts/search-session-context';
import { useShowHomeLanding } from '@/hooks/useShowHomeLanding';
import { Slot } from 'expo-router';

export default function DrawerLayout() {
  if (useShowHomeLanding()) return <HomeLanding />;

  return (
    <SearchSessionProvider>
      <SearchFocusProvider>
        <InboxSettingsProvider>
          <MailboxShell>
            <Slot />
          </MailboxShell>
        </InboxSettingsProvider>
      </SearchFocusProvider>
    </SearchSessionProvider>
  );
}
