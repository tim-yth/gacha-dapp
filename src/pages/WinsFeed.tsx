// 最近大獎 on Home: a live list. Checks for new wins every few seconds while the tab is in
// front and lets them in one at a time — newest on top, sliding in and pushing the others
// down while the oldest fades out at the bottom. Hovering (computer) pauses it; with reduced
// motion rows don't move, new ones just fade in. Each row shows how long ago it happened.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { WinFeedItem } from '../../shared/api-types';
import { GAME_BY_ID } from '../../shared/catalog';
import { getWinFeed } from '../api/endpoints';
import { AppIcon, Badge } from '../ui/display';
import { useFullMotion } from '../lib/motion';
import { fmtMoney, fmtMult } from '../lib/format';
import { t, tn } from '../lib/i18n';
import { openGame } from './parts';

interface Item extends WinFeedItem {
  k: string;
  /** Arrived while the list was showing: animates in. */
  fresh?: boolean;
}

/** Every 15 s while the page is visible: each poll is a request, and the free plan allows 100,000 a day for the whole site. */
const POLL_MS = 15_000;
/** Rows kept in memory (more than any screen shows). */
const KEEP = 14;
/** Phone: fixed number of rows. */
const PHONE_ROWS = 6;
const ROW_MIN = 58;
const HEAT_WINDOW_MS = 60_000;

const keyOf = (w: WinFeedItem) => `${w.at}|${w.game}|${w.displayName}|${w.payout}`;

function ago(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 3) return t('剛剛');
  if (s < 60) return t('{n} 秒前', { n: s });
  const m = Math.floor(s / 60);
  if (m < 60) return t('{n} 分鐘前', { n: m });
  const h = Math.floor(m / 60);
  if (h < 24) return t('{n} 小時前', { n: h });
  return t('{n} 天前', { n: Math.floor(h / 24) });
}

/** Insert by time, newest first. */
function insert(list: Item[], item: Item): Item[] {
  const i = list.findIndex((x) => x.at <= item.at);
  const next = i < 0 ? [...list, item] : [...list.slice(0, i), item, ...list.slice(i)];
  return next.slice(0, KEEP);
}

export function WinsFeed({ desktop }: { desktop: boolean }) {
  const motion = useFullMotion();
  const [items, setItems] = useState<Item[] | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [cap, setCap] = useState(desktop ? 5 : PHONE_ROWS);
  const [rowH, setRowH] = useState(60);
  const bodyRef = useRef<HTMLDivElement>(null);
  const queue = useRef<Item[]>([]);
  const known = useRef(new Set<string>());
  const latest = useRef<WinFeedItem[]>([]);
  const paused = useRef(false);

  // poll while the tab is in front; new wins wait in a queue
  useEffect(() => {
    let alive = true;
    let timer = 0;
    let ctrl: AbortController | null = null;
    let first = true;
    const load = async () => {
      ctrl?.abort();
      ctrl = new AbortController();
      try {
        const res = await getWinFeed(ctrl.signal);
        if (!alive) return;
        latest.current = res.wins;
        const all = res.wins.map((w) => ({ ...w, k: keyOf(w) }));
        const fresh = all.filter((w) => !known.current.has(w.k));
        if (first || fresh.length > 8) {
          // first load, or back after a while: show the latest at once
          first = false;
          known.current = new Set(all.map((w) => w.k));
          queue.current = [];
          setItems(all.slice(0, KEEP));
        } else if (fresh.length) {
          for (const w of fresh) known.current.add(w.k);
          queue.current = [...queue.current, ...fresh].sort((a, b) => a.at - b.at).slice(-8);
        }
        setNow(Date.now());
      } catch {
        // offline or aborted: try again next time
      }
    };
    const schedule = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === 'visible') timer = window.setTimeout(async () => {
        await load();
        if (alive) schedule();
      }, POLL_MS);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load().then(schedule);
      else window.clearTimeout(timer);
    };
    void load().then(schedule);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      ctrl?.abort();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // let queued wins in one by one, spaced like they happened (1–3 s), faster when behind
  useEffect(() => {
    let timer = 0;
    let lastIn = 0;
    const tick = () => {
      const q = queue.current;
      let delay = 300;
      if (q.length && !paused.current && document.visibilityState === 'visible' && Date.now() - lastIn >= 900) {
        const next = q.shift()!;
        lastIn = Date.now();
        setItems((list) => (list ? insert(list, { ...next, fresh: true }) : list));
        delay = q.length > 3 ? 900 : Math.min(3000, Math.max(1000, q.length ? q[0].at - next.at : 1600));
      }
      timer = window.setTimeout(tick, delay);
    };
    timer = window.setTimeout(tick, 800);
    return () => window.clearTimeout(timer);
  }, []);

  // relative times tick every second
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // computer: as many rows as fit the height beside 今日精選, spread evenly
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!desktop || !el) {
      setCap(PHONE_ROWS);
      setRowH(60);
      return;
    }
    const measure = () => {
      const h = el.clientHeight;
      if (h <= 0) return;
      const n = Math.max(1, Math.floor(h / ROW_MIN));
      setCap(n);
      setRowH(h / n);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [desktop, items === null]);

  if (items !== null && items.length === 0) return null;
  if (items === null && !desktop) return null;

  const heat = latest.current.filter((w) => w.at > now - HEAT_WINDOW_MS).length;
  const shown = (items ?? []).filter((w) => GAME_BY_ID[w.game]).slice(0, cap + 1);

  const section = (
    <section className="wins" aria-label={t('最近大獎')} data-motion={motion ? undefined : 'reduced'}>
      <header className="wins-head">
        <h2>{t('最近大獎')}</h2>
        <span className="wins-live">
          <span className="wins-dot" aria-hidden="true" />
          {heat > 0 ? tn('過去 1 分鐘 {count} 筆大獎', heat, { count: heat }) : t('即時')}
        </span>
      </header>
      <div
        ref={bodyRef}
        className="wins-body"
        style={desktop ? undefined : { height: PHONE_ROWS * rowH }}
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') paused.current = true;
        }}
        onPointerLeave={() => {
          paused.current = false;
        }}
      >
        {shown.map((w, i) => {
          const g = GAME_BY_ID[w.game];
          const out = i >= cap;
          return (
            <button
              key={w.k}
              type="button"
              className="win-row"
              data-fresh={w.fresh ? '' : undefined}
              data-out={out ? '' : undefined}
              aria-hidden={out || undefined}
              tabIndex={out ? -1 : undefined}
              style={{ height: rowH, transform: `translateY(${i * rowH}px)` }}
              onClick={() => openGame(g.id)}
            >
              <AppIcon src={g.coverSmall} size={40} alt="" />
              <span className="win-main">
                <span className="win-title">
                  {w.displayName} · {t(g.name)}
                </span>
                <span className="win-sub">{t('回購 {payout} USDT', { payout: fmtMoney(w.payout) })}</span>
              </span>
              <span className="win-side">
                <Badge color="var(--win)">{fmtMult(w.mult)}</Badge>
                <span className="win-ago">{ago(now - w.at)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
  // phone: inside the usual inset list padding, like the other sections
  return desktop ? section : <div className="list">{section}</div>;
}
