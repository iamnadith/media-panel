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

  useEffect(() => {
    let isActive = true;
    const load = () => {
      request.current ??= getCommandKDataAction().catch(() => EMPTY_COMMAND_K_DATA);
      void request.current.then(result => {
        if (isActive) { setData(result); }
      });
    };
    // Give the route and its first images a head start. Opening search also
    // starts the same request immediately if the warmup has not fired yet.
    let timer: number | undefined;
    if (isCommandKOpen || request.current) { load(); }
    else { timer = window.setTimeout(load, COMMAND_METADATA_WARMUP_DELAY_MS); }
    return () => {
      isActive = false;
      window.clearTimeout(timer);
    };
  }, [isCommandKOpen]);

  return <CommandKClient {...data} />;
}
