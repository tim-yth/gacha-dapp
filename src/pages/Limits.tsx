// 遊戲限制 (帳戶 › 遊戲限制與暫停): limits on how much you bet and lose, a play-time reminder,
// a break, self-exclusion and the 18+ confirmation. The server enforces everything (server/limits.ts):
// lower limits apply at once, higher or removed ones after 24 hours, and a break can't end early.
import { useState } from 'react';
import type { PausePeriod, PlayLimitKey, PlayLimitsDTO } from '../../shared/api-types';
import { REMINDER_CHOICES } from '../../shared/api-types';
import { Page } from '../app/Page';
import { List, Row, Section } from '../ui/List';
import { AmountField, Segmented } from '../ui/controls';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { showAlert, showBanner } from '../ui/feedback';
import { refresh as refreshAccount } from '../api/account';
import { ApiFailure } from '../api/client';
import { getPlayLimits, pauseSelf, setPlayLimits } from '../api/endpoints';
import { useResource } from '../lib/data';
import { fmtDateTime, fmtMoney } from '../lib/format';
import { haptic } from '../lib/haptics';
import { ensureAdult, pauseText } from '../lib/responsible';
import { t, useLocale } from '../lib/i18n';
import { ConnectionError } from './parts';
import './account.css';

const LIMIT_NAME: Record<PlayLimitKey, string> = {
  wagerDay: '每日下注上限',
  wagerWeek: '每週下注上限',
  lossDay: '每日虧損上限',
  lossWeek: '每週虧損上限',
};
const SHORT: Record<PlayLimitKey, string> = { wagerDay: '每日', wagerWeek: '每週', lossDay: '每日', lossWeek: '每週' };

const BREAKS: { period: PausePeriod; label: string }[] = [
  { period: '24h', label: '暫停 24 小時' },
  { period: '7d', label: '暫停 7 天' },
  { period: '30d', label: '暫停 30 天' },
];
const EXCLUSIONS: { period: PausePeriod; label: string }[] = [
  { period: '6m', label: '6 個月' },
  { period: '1y', label: '1 年' },
  { period: 'forever', label: '永久' },
];

function failAlert(e: unknown, fallback: string) {
  haptic('error');
  void showAlert({ title: e instanceof ApiFailure ? e.message : fallback, actions: [{ label: t('好'), value: true, tone: 'primary' }] });
}

function LimitSheet({ k, data, onClose, onSaved }: { k: PlayLimitKey | null; data: PlayLimitsDTO | undefined; onClose: () => void; onSaved: (d: PlayLimitsDTO) => void }) {
  const current = k && data ? data.limits[k] : null;
  const [value, setValue] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = value ?? current ?? 100;

  const save = async (next: number | null) => {
    if (!k) return;
    setBusy(true);
    try {
      const res = await setPlayLimits({ [k]: next });
      const waiting = res.limits.pending && k in res.limits.pending.limits;
      haptic('success');
      showBanner(
        waiting
          ? { title: t('{date} 起生效', { date: fmtDateTime(res.limits.pending!.at) }), subtitle: t('提高或取消上限要等 24 小時'), icon: 'clock', iconColor: 'var(--sys-orange)' }
          : { title: t('已更新'), subtitle: t(LIMIT_NAME[k]), icon: 'checkmark.circle', iconColor: 'var(--sys-green)' },
      );
      onSaved(res.limits);
      onClose();
    } catch (e) {
      failAlert(e, t('沒有儲存成功，請再試一次'));
    } finally {
      setBusy(false);
    }
  };

  const used = k && data ? Math.max(0, data.used[k]) : 0;
  const footer = k ? (
    <div className="money-foot">
      <Button size="large" full loading={busy} onClick={() => void save(shown)} feedback={false}>
        {t('設為 {amount} USDT', { amount: fmtMoney(shown) })}
      </Button>
      {current !== null ? (
        <Button size="large" full tone="plain-destructive" disabled={busy} onClick={() => void save(null)}>
          {t('取消這個上限')}
        </Button>
      ) : null}
    </div>
  ) : undefined;

  return (
    <Sheet
      open={k !== null}
      onClose={onClose}
      onClosed={() => setValue(null)}
      detents={['fit']}
      title={k ? t(LIMIT_NAME[k]) : ''}
      footer={footer}
      dismissible={!busy}
    >
      {k ? (
        <List>
          <Section footer={t('降低上限會立刻生效；提高或取消上限要等 24 小時，避免一時衝動。')}>
            <div className="money-pad">
              <AmountField value={shown} onChange={setValue} min={0.1} max={10_000_000} label={t(LIMIT_NAME[k])} compact />
            </div>
            <Row title={k.endsWith('Day') ? t('最近 24 小時') : t('最近 7 天')} detail={t('{amount} USDT', { amount: fmtMoney(used) })} />
          </Section>
        </List>
      ) : null}
    </Sheet>
  );
}

export default function Limits() {
  useLocale();
  const res = useResource('limits', (signal) => getPlayLimits(signal).then((r) => r.limits));
  const data = res.data;
  const [editing, setEditing] = useState<PlayLimitKey | null>(null);
  const [busy, setBusy] = useState(false);

  const saved = (d: PlayLimitsDTO) => {
    res.mutate(() => d);
    void refreshAccount();
  };

  const limitRow = (k: PlayLimitKey) => {
    const v = data?.limits[k] ?? null;
    const pending = data?.pending && k in data.pending.limits ? data.pending.limits[k] : undefined;
    const used = Math.max(0, data?.used[k] ?? 0);
    return (
      <Row
        key={k}
        title={t(SHORT[k])}
        subtitle={
          pending !== undefined
            ? pending === null
              ? t('{date} 起取消', { date: fmtDateTime(data!.pending!.at) })
              : t('{date} 起改為 {amount} USDT', { date: fmtDateTime(data!.pending!.at), amount: fmtMoney(pending) })
            : undefined
        }
        detail={<span className="t-num">{v === null ? t('未設定') : t('{used} / {limit}', { used: fmtMoney(used), limit: fmtMoney(v) })}</span>}
        chevron
        disabled={!data}
        onClick={() => setEditing(k)}
      />
    );
  };

  const setReminder = async (m: number) => {
    try {
      saved((await setPlayLimits({ reminderMinutes: m })).limits);
      haptic('selection');
    } catch (e) {
      failAlert(e, t('沒有儲存成功，請再試一次'));
    }
  };

  const pause = async (kind: 'break' | 'exclude', period: PausePeriod, label: string) => {
    const exclude = kind === 'exclude';
    const ok = await showAlert({
      title: exclude ? t('自我排除 {period}？', { period: t(label) }) : t('{period}？', { period: t(label) }),
      message: exclude
        ? t('這段時間你不能開新局，而且開始後就不能取消或縮短。收藏的卡片仍然可以賣回，餘額也可以提領。')
        : t('這段時間你不能開新局，也不能提前結束。收藏的卡片仍然可以賣回，餘額也可以提領。'),
      actions: [
        { label: t('取消'), value: false, tone: 'cancel' },
        { label: exclude ? t('確定排除') : t('開始暫停'), value: true, tone: 'destructive' },
      ],
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await pauseSelf({ kind, period });
      saved(r.limits);
      haptic('success');
      if (r.limits.pause) showBanner({ title: pauseText(r.limits.pause).title, subtitle: r.limits.pause.forever ? t('永久') : t('到 {date}', { date: fmtDateTime(r.limits.pause.until) }), icon: 'moon', iconColor: 'var(--sys-indigo)' });
    } catch (e) {
      failAlert(e, t('沒有設定成功，請再試一次'));
    } finally {
      setBusy(false);
    }
  };

  const p = data?.pause ?? null;
  const reminderOptions = REMINDER_CHOICES.map((m) => ({ value: m, label: m === 0 ? t('關') : t('{n} 分', { n: m }) }));

  return (
    <Page title={t('遊戲限制')} width="reading">
      {res.error && !data ? <ConnectionError message={res.error} onRetry={res.reload} /> : null}
      <List>
        {p ? (
          <Section>
            <div className="info-block">
              <div className="t-headline">{pauseText(p).title}</div>
              <div className="t-subhead t-2">{pauseText(p).message}</div>
            </div>
          </Section>
        ) : null}

        <Section header={t('下注上限')} footer={t('最近 24 小時或 7 天內下注的總金額。到了上限就不能再開新局。')}>
          {limitRow('wagerDay')}
          {limitRow('wagerWeek')}
        </Section>

        <Section header={t('虧損上限')} footer={t('虧損 = 下注減去贏回的金額。新的一局可能讓虧損超過上限時，就不能開始。')}>
          {limitRow('lossDay')}
          {limitRow('lossWeek')}
        </Section>

        <Section header={t('遊戲時間提醒')} footer={t('每玩一段時間，提醒你已經玩了多久、輸贏多少。')}>
          <div className="acct-seg">
            <Segmented<number>
              value={data?.reminderMinutes ?? 60}
              onChange={(m) => void setReminder(m)}
              options={reminderOptions}
              label={t('遊戲時間提醒')}
              disabled={!data}
            />
          </div>
        </Section>

        <Section header={t('暫停一下')} footer={t('暫停期間不能開新局，也不能提前結束。')}>
          {BREAKS.map((b) => (
            <Row key={b.period} icon="moon" iconColor="var(--sys-indigo)" title={t(b.label)} chevron disabled={!data || busy} onClick={() => void pause('break', b.period, b.label)} />
          ))}
        </Section>

        <Section header={t('自我排除')} footer={t('覺得自己玩太多時，可以選擇長時間不玩。開始後就不能取消或縮短。')}>
          {EXCLUSIONS.map((x) => (
            <Row key={x.period} icon="lock" iconColor="var(--sys-red)" title={t(x.label)} tone="destructive" disabled={!data || busy} onClick={() => void pause('exclude', x.period, x.label)} />
          ))}
        </Section>

        <Section footer={t('Voxa Bet 只開放給 18 歲以上的玩家。')}>
          {data?.adult === false ? (
            <Row
              icon="person"
              iconColor="var(--tint)"
              title={t('確認我已年滿 18 歲')}
              tone="tint"
              onClick={() => void ensureAdult().then((ok) => ok && res.reload())}
            />
          ) : (
            <Row icon="checkmark.shield" iconColor="var(--sys-green)" title={t('已確認年滿 18 歲')} detail={data ? undefined : '—'} />
          )}
        </Section>
      </List>

      <LimitSheet k={editing} data={data} onClose={() => setEditing(null)} onSaved={saved} />
    </Page>
  );
}
