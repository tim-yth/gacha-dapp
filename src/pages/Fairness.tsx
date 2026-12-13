// 公平驗證: the active seed pair (server seed shown as its fingerprint), your
// seed (editable), rounds played on this pair, and every revealed pair.
import { useState } from 'react';
import { Page } from '../app/Page';
import { switchTab } from '../app/nav';
import { Button } from '../ui/Button';
import { List, Row, Section } from '../ui/List';
import { Sheet } from '../ui/Sheet';
import { TextField } from '../ui/controls';
import { showAlert, showBanner } from '../ui/feedback';
import { getFairness, rotateSeeds, setClientSeed } from '../api/endpoints';
import { ApiFailure } from '../api/client';
import { useResource, bumpData } from '../lib/data';
import { fmtTime } from '../lib/format';
import { haptic } from '../lib/haptics';
import { ConnectionError, LoadingRows } from './parts';
import './account.css';
import { t, tn } from '../lib/i18n';

async function copy(text: string, what: string) {
  await navigator.clipboard?.writeText(text).catch(() => {});
  haptic('light');
  showBanner({ title: t('{what}已複製', { what }), icon: 'copy' });
}

function fail(e: unknown) {
  haptic('error');
  showBanner({ title: e instanceof ApiFailure ? e.message : t('沒有完成，請再試一次'), tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)' });
}

export default function Fairness() {
  const res = useResource('fairness', (s) => getFairness(s));
  const f = res.data?.fairness;
  const [editing, setEditing] = useState(false);
  const [seed, setSeed] = useState('');
  const [busy, setBusy] = useState(false);

  const rotate = async () => {
    const ok = await showAlert({
      title: t('換一組新種子？'),
      message: t('目前這組伺服器種子會公開，之前用它玩的每一局都能拿來驗算。新的一組從第 0 局開始。'),
      actions: [
        { label: t('取消'), value: false, tone: 'cancel' },
        { label: t('換新種子'), value: true, tone: 'primary' },
      ],
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await rotateSeeds();
      res.mutate(() => r);
      haptic('success');
      showBanner({ title: t('已換新種子'), subtitle: t('上一組已公開，可以驗算了'), icon: 'checkmark.shield', iconColor: 'var(--win)' });
      bumpData();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const saveSeed = async () => {
    const v = seed.trim();
    if (!v) return;
    setBusy(true);
    try {
      const r = await setClientSeed(v);
      res.mutate(() => r);
      haptic('success');
      setEditing(false);
      showBanner({ title: t('已換上你的種子'), subtitle: t('上一組伺服器種子已公開'), icon: 'checkmark.shield', iconColor: 'var(--win)' });
      bumpData();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page title={t('公平驗證')} width="reading">
      <div className="acct-head" style={{ paddingTop: 0 }}>
        <p className="t-subhead t-2 t-pretty" style={{ maxWidth: 340 }}>
          {t('每一局的結果，在你按下開始之前就由「伺服器種子」和「你的種子」決定好了。伺服器種子先給你看它的指紋，換新種子時才公開原文，你可以拿它把每一局重算一次，確認結果沒有被改過。')}
        </p>
      </div>

      {res.error && !f ? <ConnectionError message={res.error} onRetry={res.reload} /> : null}
      {!f && !res.error ? <LoadingRows rows={3} icon={0} /> : null}

      {f ? (
        <List>
          <Section header={t('目前這一組')} footer={t('想重算目前這組的局，先換一組新種子，這組的伺服器種子就會公開。')}>
            <div className="info-block">
              <span className="info-label">{t('伺服器種子的指紋')}</span>
              <button type="button" className="mono" style={{ textAlign: 'left' }} onClick={() => void copy(f.active.serverSeedHash, t('指紋'))}>
                {f.active.serverSeedHash}
              </button>
            </div>
            <div className="info-block">
              <span className="info-label">{t('你的種子')}</span>
              <button type="button" className="mono" style={{ textAlign: 'left', color: 'var(--label)' }} onClick={() => void copy(f.active.clientSeed, t('你的種子'))}>
                {f.active.clientSeed}
              </button>
            </div>
            <Row title={t('已玩局數')} detail={<span className="t-num">{f.active.nonce}</span>} />
          </Section>

          <Section>
            <Row
              icon="key"
              iconColor="var(--sys-orange)"
              title={t('改用自己的種子')}
              chevron
              wrap
              disabled={busy}
              onClick={() => {
                setSeed('');
                setEditing(true);
              }}
            />
            <Row icon="arrow.clockwise" iconColor="var(--sys-blue)" title={t('換新種子並公開這一組')} chevron wrap disabled={busy} onClick={() => void rotate()} />
            <Row icon="clock" iconColor="var(--sys-indigo)" title={t('到紀錄驗算任一局')} chevron wrap onClick={() => switchTab('activity', { popToRoot: true })} />
          </Section>

          {f.revealed.length > 0 ? (
            <Section header={t('已公開的種子')} footer={t('點一下可以複製。')}>
              {f.revealed.map((r) => (
                <div className="info-block" key={r.serverSeedHash}>
                  <span className="info-label">
                    {tn('{time} 公開 · 用了 {nonces} 局', r.nonces, { time: fmtTime(r.revealedAt), nonces: r.nonces })}
                  </span>
                  <button type="button" className="mono" style={{ textAlign: 'left', color: 'var(--label)' }} onClick={() => void copy(r.serverSeed, t('伺服器種子'))}>
                    {r.serverSeed}
                  </button>
                  <span className="mono">{t('你的種子：{seed}', { seed: r.clientSeed })}</span>
                </div>
              ))}
            </Section>
          ) : null}
        </List>
      ) : null}

      <Sheet
        open={editing}
        onClose={() => setEditing(false)}
        detents={['fit']}
        title={t('你的種子')}
        footer={
          <div style={{ padding: '0 16px' }}>
            <Button full size="large" loading={busy} disabled={!seed.trim()} onClick={() => void saveSeed()}>
              {t('換上這個種子')}
            </Button>
          </div>
        }
      >
        <div style={{ padding: '4px 16px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <p className="t-subhead t-2 t-pretty">{t('輸入任何你想用的文字（最多 64 字）。換上後，目前這組伺服器種子會公開，新的一組從第 0 局開始。')}</p>
          <TextField value={seed} onChange={(v) => setSeed(v.slice(0, 64))} placeholder={t('例如：我的幸運數字 7')} autoFocus maxLength={64} />
        </div>
      </Sheet>
    </Page>
  );
}
