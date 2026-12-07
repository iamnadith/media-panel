import { useAppState } from '@/app/AppState';
import { useEffect, useEffectEvent } from 'react';

const LISTENER_KEYDOWN = 'keydown';

export default function useKeydownHandler({
  onKeyDown: onKeyDownArg,
  keys,
  enabled = true,
  ignoreShouldRespondToKeyboardCommands = false,
}: {
  onKeyDown?: (e: KeyboardEvent) => void
  keys?: string[]
  enabled?: boolean
  ignoreShouldRespondToKeyboardCommands?: boolean
}) {
  const { shouldRespondToKeyboardCommands } = useAppState();

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    const isKeyValid = (
      !keys ||
      keys.some(key => key.toUpperCase() === e.key?.toUpperCase())
    );
    const isTextEntry = (
      document.activeElement?.tagName === 'INPUT' ||
      document.activeElement?.tagName === 'TEXTAREA'
    );
    if (isKeyValid && !isTextEntry) {
      onKeyDownArg?.(e);
    }
  });

  useEffect(() => {
    if (enabled && (
      shouldRespondToKeyboardCommands ||
      ignoreShouldRespondToKeyboardCommands
    )) {
      const listener = (event: KeyboardEvent) => onKeyDown(event);
      window.addEventListener(LISTENER_KEYDOWN, listener);
      return () => window.removeEventListener(LISTENER_KEYDOWN, listener);
    }
  }, [
    enabled,
    shouldRespondToKeyboardCommands,
    ignoreShouldRespondToKeyboardCommands,
  ]);
}
