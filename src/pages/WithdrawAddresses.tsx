// 提領 address book of one network: where a withdrawal goes. A wallet account's own wallet is always
// first and usable at once (on every EVM network; not on TRON, where wallets use another key, so a TRON
// withdrawal always goes to a saved "T…" address); saved addresses become usable
// config.money.withdrawAddressDelayMinutes after they were added (so someone who got into the account
// can't add their own address and take the money at once).
import { useState } from 'react';
import type { MoneyConfigDTO, MoneyFamily, MoneyNetworkDTO, WithdrawAddressDTO } from '../../shared/api-types';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { Icon } from '../ui/icons';
import { List, Row, Section } from '../ui/List';
import { TextField } from '../ui/controls';
import { showAlert } from '../ui/feedback';
import { fmtCountdown } from '../lib/format';
import { haptic } from '../lib/haptics';
import { isTron, shortAddress } from './money';
import { groupedAddress } from './DepositAddress';
import { t, tn } from '../lib/i18n';

const EVM_RE = /^0x[0-9a-fA-F]{40}$/;
const TRON_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
export const LABEL_MAX = 40;

/** Looks like an address of this kind of network: 0x… (42 characters) or, on TRON, T… (34). */
export function addressFits(family: MoneyFamily, address: string): boolean {
  return (family === 'tron' ? TRON_RE : EVM_RE).test(address.trim());
}

/** The address passes its built-in check (TRON: always; 0x: when written in mixed case). */
async function addressChecks(family: MoneyFamily, address: string): Promise<boolean> {
  if (family === 'tron') {
    const { fromTron } = await import('../../shared/tron');
    return fromTron(address) !== null;
  }
  const { isAddress } = await import('viem');
  return isAddress(address, { strict: true });
}

export const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** 10 → 「10 分鐘」, 1440 → 「1 天」, 90 → 「1 小時 30 分鐘」 */
export function fmtDelay(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m >= 1440 && m % 1440 === 0) return tn('{n} 天', m / 1440, { n: m / 1440 });
  if (m >= 60 && m % 60 === 0) return tn('{n} 小時', m / 60, { n: m / 60 });
  if (m > 60) return t('{h} 小時 {m} 分鐘', { h: Math.floor(m / 60), m: m % 60 });
  return tn('{n} 分鐘', m, { n: m });
}

/** 「我的錢包」, the saved name, or the short address. */
export function addressName(a: WithdrawAddressDTO): string {
  return a.own ? t('我的錢包') : (a.label ?? shortAddress(a.address));
}

/** The 「提領到」 section (the chosen network's addresses): pick a usable address, see when new ones open, add or remove. */
export function AddressPicker({ money, network, list, selected, now, busy, onSelect, onAdd, onRemove }: {
  money: MoneyConfigDTO;
  network: MoneyNetworkDTO;
  list: WithdrawAddressDTO[];
  selected: string | null;
  now: number;
  busy: boolean;
  onSelect: (address: string) => void;
  onAdd: () => void;
  onRemove: (a: WithdrawAddressDTO) => void;
}) {
  const [editing, setEditing] = useState(false);
  const removable = list.some((a) => !a.own);
  const edit = editing && removable;
  const delay = fmtDelay(money.withdrawAddressDelayMinutes);
  // Own wallet, then usable addresses, then the ones still waiting (each group keeps the server's order).
  const rank = (a: WithdrawAddressDTO) => (a.own ? 0 : a.activeAt <= now ? 1 : 2);
  const sorted = [...list].sort((x, y) => rank(x) - rank(y));
  return (
    <Section
      header={t('提領到')}
      headerAction={
        removable ? (
          <button type="button" className="money-link" onClick={() => setEditing(!edit)}>
            {edit ? t('完成') : t('編輯')}
          </button>
        ) : undefined
      }
      footer={
        isTron(network)
          ? list.length === 0
            ? t('先新增你的 TRON 收款地址（T 開頭），可以是 TronLink 等 TRON 錢包，或交易所 TRON（TRC-20）網路的地址。為了保護你的資產，新地址要等 {delay}後才能使用。', { delay })
            : t('新增的地址要等 {delay}後才能使用。只能填 {chainName}上的地址（T 開頭）。', { delay, chainName: network.chainName })
          : list.length === 0
            ? t('先新增你自己的錢包或交易所的收款地址。為了保護你的資產，新地址要等 {delay}後才能使用。', { delay })
            : t('新增的地址要等 {delay}後才能使用。只能填 {chainName}上的地址。', { delay, chainName: network.chainName })
      }
    >
      {sorted.map((a) => {
        const open = a.activeAt <= now;
        const on = open && selected !== null && sameAddress(selected, a.address);
        const name = addressName(a);
        const sub = open
          ? a.own || a.label
            ? shortAddress(a.address)
            : network.chainName
          : t('{time} 後可以使用', { time: fmtCountdown(a.activeAt - now) });
        return (
          <Row
            key={a.address}
            icon={a.own ? 'wallet' : open ? 'bookmark' : 'clock'}
            iconColor={a.own ? 'var(--tint)' : open ? 'var(--sys-indigo, var(--tint))' : 'var(--sys-gray)'}
            title={a.own || a.label ? name : <span className="t-num">{name}</span>}
            subtitle={<span className={open ? undefined : 't-num'}>{sub}</span>}
            trailing={
              edit && !a.own ? (
                <Button size="small" tone="gray" disabled={busy} onClick={() => onRemove(a)}>
                  <span style={{ color: 'var(--loss)' }}>{t('移除')}</span>
                </Button>
              ) : on ? (
                <Icon name="checkmark" size={18} weight={2.6} className="money-pick" />
              ) : null
            }
            onClick={!edit && open && !busy ? () => {
              haptic('light');
              onSelect(a.address);
            } : undefined}
            disabled={!open && !edit}
            ariaLabel={open ? t('{name}，{address}', { name, address: a.address }) : t('{name}，{sub}', { name, sub })}
          />
        );
      })}
      <Row icon="plus.circle" iconColor="var(--tint)" title={t('新增提領地址')} tone="tint" onClick={busy ? undefined : onAdd} />
    </Section>
  );
}

/** Address + optional name on the chosen network; confirms how long the wait is and that only this network works. */
export function AddAddressSheet({ open, money, network, onClose, onSubmit }: {
  open: boolean;
  money: MoneyConfigDTO;
  network: MoneyNetworkDTO;
  onClose: () => void;
  /** Resolves true when it was saved. */
  onSubmit: (address: string, label: string) => Promise<boolean>;
}) {
  const [address, setAddress] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  /** The address has a typo (its mixed-case letters don't add up). */
  const [typo, setTypo] = useState<string | null>(null);
  const clean = address.trim();
  const tron = isTron(network);
  const valid = addressFits(network.family, clean);
  /** An address of the other kind (0x… on TRON, T… elsewhere): say which kind this network needs. */
  const otherKind = !!clean && !valid && addressFits(tron ? 'evm' : 'tron', clean);
  const delay = fmtDelay(money.withdrawAddressDelayMinutes);

  const submit = async () => {
    if (!valid || busy) return;
    // TRON addresses and mixed-case 0x addresses carry a built-in check: catch a mistyped one before it's saved.
    if (!(await addressChecks(network.family, clean))) {
      haptic('error');
      setTypo(clean);
      return;
    }
    const ok = await showAlert({
      title: t('新增這個提領地址？'),
      message: (
        <>
          <div className="money-alert-addr t-mono">{groupedAddress(clean)}</div>
          {t('只能填 {chainName}上的地址，填錯網路會收不到錢。為了保護你的資產，新地址要等 {delay}後才能使用。', { chainName: network.chainName, delay })}
        </>
      ),
      actions: [
        { label: t('取消'), value: false, tone: 'cancel' },
        { label: t('新增'), value: true, tone: 'primary' },
      ],
    });
    if (!ok) return;
    setBusy(true);
    const saved = await onSubmit(clean, label.trim()).finally(() => setBusy(false));
    if (saved) onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      onClosed={() => {
        setAddress('');
        setLabel('');
        setTypo(null);
      }}
      detents={['fit', 'large']}
      title={t('新增提領地址')}
      dismissible={!busy}
      footer={
        <Button size="large" full icon="plus" loading={busy} disabled={!valid} onClick={() => void submit()}>
          {t('新增')}
        </Button>
      }
    >
      <List>
        <Section
          header={t('收款地址')}
          footer={
            otherKind
              ? <span style={{ color: 'var(--loss)' }}>{tron ? t('這是 0x 開頭的地址，TRON 要填 T 開頭的地址。') : t('這是 TRON 的地址，{chainName}要填 0x 開頭的地址。', { chainName: network.chainName })}</span>
              : clean && !valid
                ? <span style={{ color: 'var(--loss)' }}>{tron ? t('地址的格式不對，請確認是 T 開頭、共 34 個字元。') : t('地址的格式不對，請確認是 0x 開頭、共 42 個字元。')}</span>
                : typo === clean
                  ? <span style={{ color: 'var(--loss)' }}>{t('這個地址有打錯的地方。請從錢包或交易所直接複製貼上，不要手動輸入。')}</span>
                  : tron
                    ? t('貼上你自己的 TRON 錢包，或交易所 TRON（TRC-20）網路的收款地址（T 開頭）。')
                    : t('貼上你自己的錢包或交易所的 {chainName} 收款地址（0x 開頭）。', { chainName: network.chainName })
          }
        >
          <div className="money-pad">
            <TextField
              value={address}
              onChange={(v) => setAddress(v.replace(/\s+/g, ''))}
              placeholder={tron ? 'T…' : '0x…'}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              inputMode="text"
              aria-label={t('收款地址')}
              fieldClassName="t-mono"
            />
          </div>
        </Section>
        <Section header={t('名稱（選填）')} footer={t('取個好認的名字，例如「我的交易所」。')}>
          <div className="money-pad">
            <TextField value={label} onChange={(v) => setLabel(v.slice(0, LABEL_MAX))} placeholder={t('例如：我的交易所')} maxLength={LABEL_MAX} aria-label={t('名稱')} />
          </div>
        </Section>
        <div className="money-warn money-warn-inset" role="note">
          <Icon name="clock" size={16} weight={2.2} />
          <span>{t('為了保護你的資產，新地址要等 {delay}後才能使用。', { delay })}</span>
        </div>
      </List>
    </Sheet>
  );
}
