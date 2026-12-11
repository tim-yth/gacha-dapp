// Navigation core: History API with one navigation stack per tab.
//
// Every history entry we create carries { k, tab, depth, path, parentBack }.
// - push(path): new entry on the current tab's stack (history.pushState).
// - back(): pops the current tab's stack. Uses history.back() when the previous
//   history entry is the parent; otherwise rewrites the entry (deep links).
// - tab switches replace the current entry (iOS tabs are not "back"-able).
// - popstate not caused by us (Safari swipe, Android back, browser buttons)
//   updates state WITHOUT replaying our push/pop animation.
import { useSyncExternalStore } from 'react';

export type TabId = 'home' | 'games' | 'collection' | 'activity' | 'search';
export const TABS: TabId[] = ['home', 'games', 'collection', 'activity'];

export interface Entry {
  key: string;
  path: string;
}

export type TransitionKind = 'push' | 'pop' | 'tab' | 'none';

export interface NavTransition {
  id: number;
  kind: TransitionKind;
  /** Pop/push already animated by an interactive gesture or the browser. */
  instant: boolean;
  from: Entry | null;
  to: Entry;
}

export interface NavState {
  tab: TabId;
  stacks: Record<TabId, Entry[]>;
  transition: NavTransition | null;
  /** Last root tab before entering search (for the collapsed tab button). */
  lastTab: TabId;
}

interface HistState {
  k: string;
  tab: TabId;
  depth: number;
  path: string;
  /** The previous history entry is this entry's parent (history.back() is safe). */
  parentBack: boolean;
  sb: 1;
}

export const TAB_ROOT: Record<TabId, string> = {
  home: '/',
  games: '/games',
  collection: '/collection',
  activity: '/activity',
  search: '/search',
};

let keySeq = 0;
const newKey = () => `e${Date.now().toString(36)}${(++keySeq).toString(36)}`;
let transitionSeq = 0;

function rootEntry(tab: TabId): Entry {
  return { key: `root-${tab}`, path: TAB_ROOT[tab] };
}

function normalize(path: string): string {
  const p = path.split('?')[0].split('#')[0] || '/';
  return p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p;
}

/** Which tab a URL belongs to and the stack that leads to it. */
export function stackForPath(raw: string): { tab: TabId; stack: string[] } {
  const path = normalize(raw);
  if (path === '/') return { tab: 'home', stack: ['/'] };
  if (path === '/games') return { tab: 'games', stack: ['/games'] };
  if (path.startsWith('/games/')) return { tab: 'games', stack: ['/games', path] };
  if (path === '/collection') return { tab: 'collection', stack: ['/collection'] };
  if (path.startsWith('/collection/')) return { tab: 'collection', stack: ['/collection', path] };
  if (path === '/activity') return { tab: 'activity', stack: ['/activity'] };
  if (path.startsWith('/activity/')) return { tab: 'activity', stack: ['/activity', path] };
  if (path === '/search') return { tab: 'search', stack: ['/search'] };
  if (path === '/account/ledger' || path === '/account/limits') return { tab: 'home', stack: ['/', '/account', path] };
  return { tab: 'home', stack: ['/', path] };
}

function emptyStacks(): Record<TabId, Entry[]> {
  return {
    home: [rootEntry('home')],
    games: [rootEntry('games')],
    collection: [rootEntry('collection')],
    activity: [rootEntry('activity')],
    search: [rootEntry('search')],
  };
}

function writeHistory(mode: 'push' | 'replace', tab: TabId, entry: Entry, depth: number, parentBack: boolean) {
  const st: HistState = { k: entry.key, tab, depth, path: entry.path, parentBack, sb: 1 };
  const url = entry.path + (mode === 'replace' ? location.search : '');
  if (mode === 'push') history.pushState(st, '', entry.path);
  else history.replaceState(st, '', url);
}

/* ---------------- store ---------------- */

let state: NavState = boot();
const listeners = new Set<() => void>();

function boot(): NavState {
  const stacks = emptyStacks();
  if (typeof window === 'undefined') return { tab: 'home', stacks, transition: null, lastTab: 'home' };
  const hs = history.state as HistState | null;
  const { tab, stack } = stackForPath(location.pathname);
  stacks[tab] = stack.map((p, i) => (i === 0 ? rootEntry(tab) : { key: i === stack.length - 1 && hs?.sb ? hs.k : newKey(), path: p }));
  const top = stacks[tab][stacks[tab].length - 1];
  // A reload keeps parentBack from the existing entry; a fresh deep link has no parent entry.
  writeHistory('replace', tab, top, stacks[tab].length - 1, hs?.sb ? hs.parentBack && hs.path === top.path : false);
  return { tab, stacks, transition: null, lastTab: tab === 'search' ? 'home' : tab };
}

function set(next: NavState) {
  state = next;
  for (const l of [...listeners]) l();
}

export function getNav(): NavState {
  return state;
}

export function subscribeNav(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useNav(): NavState {
  return useSyncExternalStore(subscribeNav, getNav, getNav);
}

export function currentEntry(s: NavState = state): Entry {
  const st = s.stacks[s.tab];
  return st[st.length - 1];
}

export function currentPath(): string {
  return currentEntry().path;
}

function transition(kind: TransitionKind, from: Entry | null, to: Entry, instant = false): NavTransition {
  return { id: ++transitionSeq, kind, from, to, instant };
}

/* ---------------- actions ---------------- */

/** Push a page on the current tab (tab roots switch tabs instead). */
export function push(rawPath: string): void {
  const path = normalize(rawPath);
  const rootTab = (Object.keys(TAB_ROOT) as TabId[]).find((t) => TAB_ROOT[t] === path);
  if (rootTab) {
    switchTab(rootTab, { popToRoot: true });
    return;
  }
  const cur = currentEntry();
  if (cur.path === path) return;
  const entry: Entry = { key: newKey(), path };
  let tab = state.tab;
  // Search is a transient tab: pages opened from it live on the games/home stacks.
  if (tab === 'search') {
    const target = stackForPath(path).tab;
    tab = target === 'search' ? 'home' : target;
    const stacks = { ...state.stacks, [tab]: [rootEntry(tab), entry] };
    writeHistory('replace', tab, rootEntry(tab), 0, false);
    writeHistory('push', tab, entry, 1, true);
    set({ ...state, tab, stacks, lastTab: tab, transition: transition('push', cur, entry) });
    return;
  }
  const stack = [...state.stacks[tab], entry];
  writeHistory('push', tab, entry, stack.length - 1, true);
  set({ ...state, stacks: { ...state.stacks, [tab]: stack }, transition: transition('push', cur, entry) });
}

/** Replace the current page (no animation). */
export function replace(rawPath: string): void {
  const path = normalize(rawPath);
  const tab = state.tab;
  const stack = [...state.stacks[tab]];
  const entry: Entry = { key: newKey(), path };
  const prev = stack[stack.length - 1];
  stack[stack.length - 1] = entry;
  const hs = history.state as HistState | null;
  writeHistory('replace', tab, entry, stack.length - 1, hs?.parentBack ?? false);
  set({ ...state, stacks: { ...state.stacks, [tab]: stack }, transition: transition('none', prev, entry) });
}

type BackMode = 'animated' | 'instant';
let pendingBack: BackMode | null = null;

/** Pop the current tab's stack. `instant` after an interactive swipe already animated it. */
export function back(mode: BackMode = 'animated'): void {
  const stack = state.stacks[state.tab];
  if (stack.length <= 1) {
    if (state.tab === 'search') switchTab(state.lastTab);
    return;
  }
  const hs = history.state as HistState | null;
  if (hs?.sb && hs.parentBack && hs.k === stack[stack.length - 1].key) {
    pendingBack = mode;
    history.back();
    // Safety: if popstate never arrives (blocked), pop locally.
    window.setTimeout(() => {
      if (pendingBack) {
        pendingBack = null;
        popLocal(mode);
      }
    }, 600);
    return;
  }
  popLocal(mode);
}

function popLocal(mode: BackMode) {
  const tab = state.tab;
  const stack = state.stacks[tab].slice(0, -1);
  const from = state.stacks[tab][state.stacks[tab].length - 1];
  const to = stack[stack.length - 1];
  writeHistory('replace', tab, to, stack.length - 1, false);
  set({ ...state, stacks: { ...state.stacks, [tab]: stack }, transition: transition('pop', from, to, mode === 'instant') });
}

/** Back to the tab root (re-tapping the selected tab). */
export function popToRoot(): void {
  const tab = state.tab;
  const stack = state.stacks[tab];
  if (stack.length <= 1) return;
  const from = stack[stack.length - 1];
  const to = stack[0];
  writeHistory('replace', tab, to, 0, false);
  set({ ...state, stacks: { ...state.stacks, [tab]: [to] }, transition: transition('pop', from, to) });
}

export function switchTab(tab: TabId, opts: { popToRoot?: boolean } = {}): void {
  if (tab === state.tab) {
    if (opts.popToRoot) popToRoot();
    return;
  }
  const stacks = { ...state.stacks };
  if (opts.popToRoot) stacks[tab] = [stacks[tab][0]];
  const from = currentEntry();
  const to = stacks[tab][stacks[tab].length - 1];
  writeHistory('replace', tab, to, stacks[tab].length - 1, false);
  set({
    ...state,
    tab,
    stacks,
    lastTab: tab === 'search' ? (state.tab === 'search' ? state.lastTab : state.tab) : tab,
    transition: transition('tab', from, to),
  });
}

/* ---------------- browser navigation ---------------- */

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', (e) => {
    const hs = e.state as HistState | null;
    const mode = pendingBack;
    pendingBack = null;
    const from = currentEntry();
    if (!hs?.sb) {
      // Not ours (e.g. a hash change or an external entry): rebuild from the URL.
      const { tab, stack } = stackForPath(location.pathname);
      const stacks = { ...state.stacks, [tab]: stack.map((p, i) => (i === 0 ? rootEntry(tab) : { key: newKey(), path: p })) };
      const to = stacks[tab][stacks[tab].length - 1];
      writeHistory('replace', tab, to, stacks[tab].length - 1, false);
      set({ ...state, tab, stacks, transition: transition('none', from, to, true) });
      return;
    }
    const tab = hs.tab;
    const cur = state.stacks[tab];
    let stack: Entry[];
    if (hs.depth < cur.length && cur[hs.depth]?.path === hs.path) {
      stack = cur.slice(0, hs.depth + 1);
    } else {
      // Forward navigation or a stack we no longer hold: rebuild to that depth.
      const paths = stackForPath(hs.path).stack;
      stack = paths.map((p, i) => (i === 0 ? rootEntry(tab) : cur[i]?.path === p ? cur[i] : { key: i === paths.length - 1 ? hs.k : newKey(), path: p }));
    }
    const to = stack[stack.length - 1];
    const sameTab = tab === state.tab;
    const isPop = sameTab && stack.length < cur.length;
    const kind: TransitionKind = !sameTab ? 'tab' : isPop ? 'pop' : 'none';
    // Animate only pops we started from our own back button.
    const instant = !(isPop && mode === 'animated');
    set({
      ...state,
      tab,
      stacks: { ...state.stacks, [tab]: stack },
      lastTab: tab === 'search' ? state.lastTab : tab,
      transition: transition(kind, from, to, instant),
    });
  });
}

/** Anchor-like helper for onClick handlers. */
export function link(path: string) {
  return (e?: { preventDefault?: () => void }) => {
    e?.preventDefault?.();
    push(path);
  };
}
