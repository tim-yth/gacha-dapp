// App shell: one navigation stack per tab, iOS push/pop with interactive
// edge swipe, tab cross-fade, floating glass tab bar, sheet push-back.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { animate } from 'motion/react';
import type { AnimationPlaybackControls } from 'motion/react';
import { Icon } from '../ui/icons';
import type { IconName } from '../ui/icons';
import { pushBack } from '../ui/Sheet';
import { haptic } from '../lib/haptics';
import { fullMotionNow } from '../lib/motion';
import { safeArea, isIOS } from '../lib/viewport';
import { useAccount } from '../api/account';
import { usePlayReminder } from '../lib/responsible';
import { TABS, back, currentEntry, getNav, popToRoot, switchTab, useNav } from './nav';
import type { Entry, TabId } from './nav';
import { ScreenContext } from './Page';
import type { ScreenInfo } from './Page';
import { isFullScreen, renderRoute } from './routes';
import { setSearchQuery, useSearchQuery } from './search';
import { Sidebar } from './Sidebar';
import { useDesktop } from '../ui/breakpoints';
import './shell.css';
import { t } from '../lib/i18n';

const ALL_TABS: TabId[] = ['home', 'games', 'collection', 'activity', 'search'];
const SPRING = { type: 'spring' as const, visualDuration: 0.48, bounce: 0 };

/* ---------------- shell ---------------- */

export function Shell() {
  usePlayReminder();
  const nav = useNav();
  const visited = useRef(new Set<TabId>());
  visited.current.add(nav.tab);
  const ref = useRef<HTMLDivElement>(null);
  const top = currentEntry(nav);
  const desktop = useDesktop();

  // Presenting view shrinks behind a large sheet.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = (p: number) => {
      if (p <= 0.001) {
        el.style.transform = '';
        el.style.borderRadius = '';
        el.style.overflow = '';
        return;
      }
      const dy = (safeArea().top || 0) * 0.6 * p;
      el.style.transform = `translate3d(0, ${dy}px, 0) scale(${1 - 0.08 * p})`;
      el.style.borderRadius = `${14 * p}px`;
    };
    apply(pushBack.get());
    return pushBack.on('change', apply);
  }, []);

  return (
    <div id="app" ref={ref} className="shell" data-desktop={desktop ? '' : undefined}>
      {desktop ? <Sidebar /> : null}
      <div className="shell-main" data-fullscreen={isFullScreen(top.path) ? '' : undefined}>
        {ALL_TABS.filter((t) => visited.current.has(t)).map((t) => (
          <TabStack key={t} tab={t} active={t === nav.tab} />
        ))}
        <OfflinePill />
      </div>
      {desktop ? null : <TabBar hidden={isFullScreen(top.path)} />}
    </div>
  );
}

/* ---------------- one tab's stack ---------------- */

function TabStack({ tab, active }: { tab: TabId; active: boolean }) {
  const nav = useNav();
  const stack = nav.stacks[tab];
  const t = nav.transition;
  const layerRef = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<string, HTMLDivElement>());
  const anims = useRef<AnimationPlaybackControls[]>([]);
  const [doneTid, setDoneTid] = useState(0);
  const [animTid, setAnimTid] = useState(0);
  const [swiping, setSwiping] = useState(false);
  const scrollTops = useRef(new Map<string, Set<() => void>>());
  const stackRef = useRef(stack);
  stackRef.current = stack;

  const exiting =
    active && t && t.kind === 'pop' && !t.instant && t.from && t.id !== doneTid && !stack.some((e) => e.key === t.from!.key) ? t.from : null;
  const list: Entry[] = exiting ? [...stack, exiting] : stack;
  const topIndex = list.length - 1;
  const showBelow = (animTid !== 0 && animTid === t?.id) || swiping;

  const stopAll = () => {
    anims.current.forEach((a) => a.stop());
    anims.current = [];
  };
  const resetAll = () => {
    els.current.forEach((el) => {
      el.style.transform = '';
      el.removeAttribute('data-moving');
      const dim = el.querySelector<HTMLElement>(':scope > .screen-dim');
      if (dim) dim.style.opacity = '0';
    });
  };

  useLayoutEffect(() => {
    if (!t || !active) return;
    const layer = layerRef.current;
    if (t.kind === 'tab') {
      stopAll();
      resetAll();
      if (layer && fullMotionNow()) anims.current.push(animate(layer, { opacity: [0.4, 1] }, { duration: 0.16, ease: 'easeOut' }));
      return;
    }
    if (t.kind === 'none' || t.instant || !t.from) {
      stopAll();
      resetAll();
      if (t.instant && t.kind === 'pop' && !isIOS && layer && fullMotionNow()) {
        // Android/desktop back button: a quick fade instead of nothing.
        const el = els.current.get(t.to.key);
        if (el) anims.current.push(animate(el, { opacity: [0.6, 1] }, { duration: 0.15 }));
      }
      return;
    }
    const fromEl = els.current.get(t.from.key);
    const toEl = els.current.get(t.to.key);
    if (!fromEl || !toEl) return;
    stopAll();
    setAnimTid(t.id);
    const w = layer?.clientWidth || window.innerWidth;
    const dimOf = (el: HTMLElement) => el.querySelector<HTMLElement>(':scope > .screen-dim')!;
    const finish = () => {
      resetAll();
      setAnimTid(0);
      if (t.kind === 'pop') setDoneTid(t.id);
    };
    if (!fullMotionNow()) {
      const incoming = t.kind === 'push' ? toEl : fromEl;
      const a = animate(incoming, { opacity: t.kind === 'push' ? [0, 1] : [1, 0] }, { duration: 0.2, ease: 'easeOut' });
      anims.current.push(a);
      a.then(() => {
        incoming.style.opacity = '';
        finish();
      });
      return;
    }
    if (t.kind === 'push') {
      toEl.setAttribute('data-moving', '');
      const a = animate(toEl, { transform: [`translate3d(${w}px,0,0)`, 'translate3d(0,0,0)'] }, SPRING);
      anims.current.push(a, animate(fromEl, { transform: ['translate3d(0,0,0)', `translate3d(${-w * 0.3}px,0,0)`] }, SPRING), animate(dimOf(fromEl), { opacity: [0, 0.1] }, SPRING));
      a.then(finish);
    } else {
      fromEl.setAttribute('data-moving', '');
      const cur = new DOMMatrixReadOnly(getComputedStyle(fromEl).transform).m41 || 0;
      const a = animate(fromEl, { transform: [`translate3d(${cur}px,0,0)`, `translate3d(${w}px,0,0)`] }, SPRING);
      anims.current.push(a, animate(toEl, { transform: [`translate3d(${-w * 0.3 + cur * 0.3}px,0,0)`, 'translate3d(0,0,0)'] }, SPRING), animate(dimOf(toEl), { opacity: [0.1, 0] }, SPRING));
      a.then(finish);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t?.id]);

  /* ---- interactive edge swipe (back) ---- */
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || !active) return;
    let sx = 0;
    let sy = 0;
    let mode: 'idle' | 'maybe' | 'swipe' = 'idle';
    let lastX = 0;
    let lastT = 0;
    let v = 0;
    let w = 0;
    let topEl: HTMLDivElement | undefined;
    let belowEl: HTMLDivElement | undefined;
    const set = (dx: number) => {
      if (topEl) topEl.style.transform = `translate3d(${dx}px,0,0)`;
      if (belowEl) {
        belowEl.style.transform = `translate3d(${-w * 0.3 + dx * 0.3}px,0,0)`;
        const dim = belowEl.querySelector<HTMLElement>(':scope > .screen-dim');
        if (dim) dim.style.opacity = String(0.1 * (1 - dx / w));
      }
    };
    const onStart = (e: TouchEvent) => {
      const st = stackRef.current;
      if (e.touches.length !== 1 || st.length < 2 || anims.current.length) {
        mode = 'idle';
        return;
      }
      const tt = e.touches[0];
      if (tt.clientX > 24) {
        mode = 'idle';
        return;
      }
      sx = tt.clientX;
      sy = tt.clientY;
      lastX = sx;
      lastT = e.timeStamp;
      v = 0;
      mode = 'maybe';
    };
    const onMove = (e: TouchEvent) => {
      if (mode === 'idle') return;
      const tt = e.touches[0];
      const dx = tt.clientX - sx;
      const dy = tt.clientY - sy;
      if (mode === 'maybe') {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        if (dx <= 0 || Math.abs(dy) > dx) {
          mode = 'idle';
          return;
        }
        mode = 'swipe';
        w = layer.clientWidth;
        const st = stackRef.current;
        topEl = els.current.get(st[st.length - 1].key);
        belowEl = els.current.get(st[st.length - 2].key);
        topEl?.setAttribute('data-moving', '');
        setSwiping(true);
      }
      if (e.cancelable) e.preventDefault();
      const dt = Math.max(1, e.timeStamp - lastT);
      v = v * 0.35 + (((tt.clientX - lastX) / dt) * 1000) * 0.65;
      lastX = tt.clientX;
      lastT = e.timeStamp;
      set(Math.max(0, dx));
    };
    const onEnd = (e: TouchEvent) => {
      if (mode !== 'swipe') {
        mode = 'idle';
        return;
      }
      mode = 'idle';
      const tt = e.changedTouches[0];
      const dx = Math.max(0, tt.clientX - sx);
      const vel = e.timeStamp - lastT > 80 ? 0 : v;
      const complete = dx + vel * 0.25 > w * 0.5;
      const from = dx;
      const to = complete ? w : 0;
      const a = animate(from, to, {
        type: 'spring',
        visualDuration: 0.36,
        bounce: 0,
        velocity: vel,
        onUpdate: set,
      });
      anims.current.push(a);
      a.then(() => {
        anims.current = anims.current.filter((x) => x !== a);
        if (complete) {
          haptic('selection');
          back('instant');
        } else {
          topEl?.removeAttribute('data-moving');
          if (topEl) topEl.style.transform = '';
          if (belowEl) belowEl.style.transform = '';
        }
        setSwiping(false);
      });
    };
    layer.addEventListener('touchstart', onStart, { passive: true });
    layer.addEventListener('touchmove', onMove, { passive: false });
    layer.addEventListener('touchend', onEnd);
    layer.addEventListener('touchcancel', onEnd);
    return () => {
      layer.removeEventListener('touchstart', onStart);
      layer.removeEventListener('touchmove', onMove);
      layer.removeEventListener('touchend', onEnd);
      layer.removeEventListener('touchcancel', onEnd);
    };
  }, [active]);

  // Re-tapping the selected tab scrolls its top page to the top.
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent).detail !== tab) return;
      const st = stackRef.current;
      scrollTops.current.get(st[st.length - 1].key)?.forEach((fn) => fn());
    };
    window.addEventListener('sb:scrolltop', on);
    return () => window.removeEventListener('sb:scrolltop', on);
  }, [tab]);

  return (
    <div ref={layerRef} className="tab-layer" data-active={active ? '' : undefined} aria-hidden={active ? undefined : true}>
      {list.map((entry, i) => (
        <ScreenView
          key={entry.key}
          entry={entry}
          depth={Math.min(i, stack.length - 1)}
          tab={tab}
          hidden={!(i === topIndex || (i === topIndex - 1 && showBelow))}
          inert={i !== topIndex || entry === exiting}
          register={(el) => {
            if (el) els.current.set(entry.key, el);
            else els.current.delete(entry.key);
          }}
          scrollTops={scrollTops.current}
        />
      ))}
    </div>
  );
}

function ScreenView({
  entry,
  depth,
  tab,
  hidden,
  inert,
  register,
  scrollTops,
}: {
  entry: Entry;
  depth: number;
  tab: TabId;
  hidden: boolean;
  inert: boolean;
  register: (el: HTMLDivElement | null) => void;
  scrollTops: Map<string, Set<() => void>>;
}) {
  const tabbar = !isFullScreen(entry.path);
  const onScrollTop = useCallback(
    (fn: () => void) => {
      let set = scrollTops.get(entry.key);
      if (!set) scrollTops.set(entry.key, (set = new Set()));
      set.add(fn);
      return () => {
        set!.delete(fn);
      };
    },
    [entry.key, scrollTops],
  );
  const info = useMemo<ScreenInfo>(() => ({ depth, tab, tabbar, onScrollTop }), [depth, tab, tabbar, onScrollTop]);
  // Render the route once per entry (paths never change for an entry).
  const content = useMemo(() => renderRoute(entry.path), [entry.path]);
  return (
    <div ref={register} className="screen" data-hidden={hidden ? '' : undefined} inert={inert || undefined} data-path={entry.path}>
      <ScreenContext.Provider value={info}>{content}</ScreenContext.Provider>
      <div className="screen-dim" />
    </div>
  );
}

/* ---------------- tab bar ---------------- */

const TAB_META: Record<Exclude<TabId, 'search'>, { label: string; icon: IconName }> = {
  home: { label: '首頁', icon: 'house' },
  games: { label: '遊戲', icon: 'gamecontroller' },
  collection: { label: '收藏', icon: 'cards' },
  activity: { label: '紀錄', icon: 'clock' },
};

function selectTab(tab: TabId) {
  const nav = getNav();
  if (tab === nav.tab) {
    if (nav.stacks[tab].length > 1) popToRoot();
    else window.dispatchEvent(new CustomEvent('sb:scrolltop', { detail: tab }));
    return;
  }
  switchTab(tab);
}

function TabBar({ hidden }: { hidden: boolean }) {
  const nav = useNav();
  const searchMode = nav.tab === 'search';
  const current = searchMode ? nav.lastTab : nav.tab;
  const index = Math.max(0, TABS.indexOf(current));
  const capRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x0: number; dragging: boolean; last: number } | null>(null);
  const suppress = useRef(false);
  const query = useSearchQuery();
  const inputRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    capRef.current?.style.setProperty('--lens-x', String(index));
  }, [index, searchMode]);

  useEffect(() => {
    if (searchMode) {
      const t = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 380);
      return () => window.clearTimeout(t);
    }
  }, [searchMode]);

  const posFromX = (clientX: number) => {
    const el = capRef.current!;
    const r = el.getBoundingClientRect();
    const item = (r.width - 8) / 4;
    return Math.min(3, Math.max(0, (clientX - r.left - 4) / item - 0.5));
  };

  if (searchMode) {
    const meta = TAB_META[nav.lastTab === 'search' ? 'home' : (nav.lastTab as Exclude<TabId, 'search'>)];
    return (
      <nav className="tabbar" data-hidden={hidden ? '' : undefined} aria-label={t('分頁')}>
        <button
          type="button"
          className="tab-round glass"
          data-press="glass"
          aria-label={t('回到{label}', { label: t(meta.label) })}
          onClick={() => {
            haptic('selection');
            setSearchQuery('');
            switchTab(nav.lastTab);
          }}
        >
          <Icon name={meta.icon} filled size={26} />
        </button>
        <label className="tab-search-field glass">
          <Icon name="magnifyingglass" size={20} weight={2} />
          <input
            ref={inputRef}
            type="search"
            inputMode="search"
            enterKeyHint="search"
            placeholder={t('遊戲名稱')}
            aria-label={t('搜尋遊戲')}
            value={query}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') inputRef.current?.blur();
            }}
          />
          {query ? (
            <button
              type="button"
              aria-label={t('清除')}
              onClick={() => {
                setSearchQuery('');
                inputRef.current?.focus();
              }}
              style={{ display: 'grid', placeItems: 'center', width: 24, height: 24, borderRadius: 12, background: 'var(--label-3)', color: 'var(--bg)' }}
            >
              <Icon name="xmark" size={12} weight={3} />
            </button>
          ) : null}
        </label>
      </nav>
    );
  }

  return (
    <nav className="tabbar" data-hidden={hidden ? '' : undefined} aria-label={t('分頁')}>
      <div
        ref={capRef}
        className="tabbar-capsule glass"
        role="tablist"
        style={{ '--lens-x': index } as CSSProperties}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          drag.current = { id: e.pointerId, x0: e.clientX, dragging: false, last: index };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          if (!d.dragging) {
            if (Math.abs(e.clientX - d.x0) < 8) return;
            d.dragging = true;
            capRef.current?.setPointerCapture(e.pointerId);
            capRef.current?.setAttribute('data-dragging', '');
          }
          const pos = posFromX(e.clientX);
          capRef.current?.style.setProperty('--lens-x', pos.toFixed(3));
          const near = Math.round(pos);
          if (near !== d.last) {
            d.last = near;
            haptic('selection');
          }
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (!d || !d.dragging) return;
          capRef.current?.removeAttribute('data-dragging');
          suppress.current = true;
          window.setTimeout(() => (suppress.current = false), 0);
          const near = Math.round(posFromX(e.clientX));
          capRef.current?.style.setProperty('--lens-x', String(near));
          const tab = TABS[near];
          if (tab && tab !== nav.tab) switchTab(tab);
          else capRef.current?.style.setProperty('--lens-x', String(index));
        }}
        onPointerCancel={() => {
          drag.current = null;
          capRef.current?.removeAttribute('data-dragging');
          capRef.current?.style.setProperty('--lens-x', String(index));
        }}
      >
        <span className="tab-lens" aria-hidden="true" />
        {TABS.map((tab) => {
          const m = TAB_META[tab as Exclude<TabId, 'search'>];
          const sel = tab === current;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={sel}
              className="tab-item"
              data-press="soft"
              onClick={() => {
                if (suppress.current) return;
                haptic('selection');
                selectTab(tab);
              }}
            >
              <Icon name={m.icon} filled={sel} size={26} />
              <span>{t(m.label)}</span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="tab-round glass"
        data-press="glass"
        aria-label={t('搜尋')}
        aria-selected={false}
        onClick={() => {
          haptic('selection');
          switchTab('search');
        }}
      >
        <Icon name="magnifyingglass" size={24} weight={2} />
      </button>
    </nav>
  );
}

/* ---------------- offline pill ---------------- */

function OfflinePill() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const { status } = useAccount();
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  if (online && status !== 'error') return null;
  return (
    <div className="offline-pill glass" role="status">
      <Icon name="wifi.slash" size={16} weight={2} />
      {online ? t('暫時連不上，正在重試') : t('目前沒有網路')}
    </div>
  );
}
