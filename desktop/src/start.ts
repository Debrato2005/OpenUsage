import { useEffect, useState } from 'react';
import { invoke, replies, type Bootstrap, type LocalUsageRange, type LocalUsageView, type OverviewLayout, type ProfileRecord } from './contracts';

// The first Overview needs four reads. They start with the script and not after an empty screen, so a quick reply gives one picture and no loading state before it.
type Read<T> = { reply: Promise<T>; value?: T };
const reads = new Map<string, Read<unknown>>();
const begin = <T,>(name: string, reply: Promise<T>) => { const own: Read<T> = { reply }; reads.set(name, own); return reply.then(value => { own.value = value; return value; }); };
/** The reply of an early read when it is here already. */
const peek = <T,>(name: string) => reads.get(name)?.value as T | undefined;
/** The first picture needs this reply, so it does not wait for the picture. */
const now = <T,>(ask: () => Promise<T>) => { const wait = replies.wait; replies.wait = null; try { return ask(); } finally { replies.wait = wait; } };
/** The first reader gets the early read. Every later reader asks again. */
const take = <T,>(name: string, ask: () => Promise<T>) => { const own = reads.get(name) as Read<T> | undefined; reads.delete(name); return own ? own.reply : now(ask); };

const usage = (range: LocalUsageRange) => `usage:${JSON.stringify(range)}`, first: LocalUsageRange = { days: 30 };
const askUsage = (range: LocalUsageRange) => invoke('load_local_usage', { ...range, period: 'day' });

export const startupNow = () => peek<Bootstrap>('startup'), readStartup = (again: boolean) => again ? invoke('bootstrap') : take('startup', () => invoke('bootstrap'));
export const profilesNow = () => peek<{ profiles: ProfileRecord[] }>('profiles')?.profiles, readProfiles = () => take('profiles', () => invoke('list_profiles'));
export const usageNow = (range: LocalUsageRange) => peek<LocalUsageView>(usage(range)), readUsage = (range: LocalUsageRange) => take(usage(range), () => askUsage(range));
// A missing layout is the usual one, so this read never fails the others.
const askLayout = () => invoke('load_overview_layout').catch(() => null);
export const layoutNow = () => peek<OverviewLayout | null>('layout'), readLayout = () => take('layout', askLayout);

let show = () => {};
const shown = new Promise<void>(done => { show = done; });
/** The first picture is drawn. It is on the screen when the frame after the next one starts, and the work that waited comes after that frame. */
export const pictureDrawn = () => { requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(show))); };
/** True when the first picture is on the screen. */
export function usePictureShown() {
  const [on, setOn] = useState(replies.wait === null);
  useEffect(() => { let current = true; void replies.wait?.then(() => { if (current) setOn(true); }); return () => { current = false; }; }, []);
  return on;
}

/** Resolves when the first reads are here, or after a tenth of a second, so a slow reply shows the loading state. */
export function firstReads() {
  const all = begin('startup', invoke('bootstrap')).then(async data => {
    if (data.storage !== 'ready') return;
    const own = [begin(usage(first), askUsage(first)), begin('profiles', invoke('list_profiles')), begin('layout', askLayout())];
    // The other reads run meanwhile, and their replies fill the page after the picture. Half a second is enough for a page that draws none.
    replies.wait = shown; void shown.then(() => { replies.wait = null; }); setTimeout(show, 500);
    await Promise.all(own);
  });
  return Promise.race([all.catch(() => {}), new Promise<void>(done => setTimeout(done, 100))]);
}
