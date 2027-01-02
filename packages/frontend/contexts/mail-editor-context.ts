import { createContext, useContext, useLayoutEffect, useSyncExternalStore } from 'react';
import { useIsFocused } from 'expo-router';

/** A full composer and an inline reply both supply their own bottom actions. */
export const MailEditorContext = createContext<((editing: boolean) => void) | null>(null);

const noViewport = () => null;

function readVisibleHeight() {
  const viewport = typeof window === 'undefined' ? null : window.visualViewport;
  // Chromium resizes the layout viewport. Some mobile browsers only shrink
  // the visible one. Don't resize the app in response to pinch zoom.
  return viewport?.scale === 1 && viewport.height < window.innerHeight ? viewport.height : null;
}

function subscribeViewport(update: () => void) {
  const viewport = typeof window === 'undefined' ? null : window.visualViewport;
  viewport?.addEventListener('resize', update);
  return () => viewport?.removeEventListener('resize', update);
}

const inactive = () => () => {};

export function useMailEditorHeight(editing: boolean) {
  return useSyncExternalStore(
    editing ? subscribeViewport : inactive,
    editing ? readVisibleHeight : noViewport,
    noViewport,
  );
}

export function useMailEditorFocus() {
  const setEditing = useContext(MailEditorContext);
  // A route can remain mounted behind another conversation or the mailbox.
  const focused = useIsFocused();
  useLayoutEffect(() => {
    if (!focused || !setEditing) return;
    setEditing(true);
    return () => setEditing(false);
  }, [focused, setEditing]);
}
