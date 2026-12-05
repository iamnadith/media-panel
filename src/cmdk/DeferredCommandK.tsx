'use client';

import { useEffect, useRef, useState } from 'react';
import { useAppState } from '@/app/AppState';
import { getCommandKDataAction } from './actions';
import type { CommandKData } from './data';
import CommandKClient from './CommandKClient';

// The command surface must remain usable even when a cold database/category
// read is unavailable. Media search is fetched only after the user types, so
// an empty metadata snapshot is a safe shell fallback rather than rendering
// no search panel at all.
const EMPTY_COMMAND_K_DATA: CommandKData = {
  recents: [],
  years: [],
  cameras: [],
  lenses: [],
  albums: [],
  tags: [],
  recipes: [],
  films: [],
  focalLengths: [],
  categories: [],
  studios: [],
  performers: [],
  contentTypes: [],
  footer: '',
};
const COMMAND_METADATA_WARMUP_DELAY_MS = 1200;

export default function DeferredCommandK() {
  // Mount the command surface immediately. The category snapshot is helpful
  // for its initial sections, but it must never gate the search button or
  // keyboard shortcut behind a slow/failing server action.
  const [data, setData] = useState<CommandKData>(EMPTY_COMMAND_K_DATA);
  const { isCommandKOpen } = useAppState();
  const request = useRef<Promise<CommandKData> | undefined>(undefined);
  const hasAttemptedWarmup = useRef(false);

  useEffect(() => {
    let isActive = true;
    const load = () => {
      hasAttemptedWarmup.current = true;
      const pending = request.current ??= getCommandKDataAction();
      void pending.then(result => {
        if (isActive) { setData(result); }
      }, () => {
        // Keep the search shell usable. The next explicit open can retry.
        if (request.current === pending) { request.current = undefined; }
      });
    };
    // Give the route and its first images a head start. Opening search also
    // starts the same request immediately if the warmup has not fired yet.
    let timer: number | undefined;
    const scheduleWarmup = () => {
      window.clearTimeout(timer);
      if (!document.hidden) {
        timer = window.setTimeout(() => {
          if (document.hidden) { return; }
          document.removeEventListener('visibilitychange', scheduleWarmup);
          load();
        }, COMMAND_METADATA_WARMUP_DELAY_MS);
      }
    };
    if (isCommandKOpen || request.current) { load(); }
    else if (!hasAttemptedWarmup.current) {
      document.addEventListener('visibilitychange', scheduleWarmup);
      scheduleWarmup();
    }
    return () => {
      isActive = false;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', scheduleWarmup);
    };
  }, [isCommandKOpen]);

  return <CommandKClient {...data} />;
}
