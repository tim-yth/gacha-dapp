import { useEffect } from 'react';
import { fmtMoney } from '../format';
import { useStore } from '../store';
import { Icon } from '../components/icons';
import { setMuted } from '../sound';
import { Pnl } from '../components/ui';

/** 我的：戰績、錢包、紀錄 / 驗證 / 說明入口，全部收在這裡。 */
export default function Me() {
  const { go, plays, spent, earned, balance, connected, walletName, address, disconnect, animOn, setAnimOn, soundOn, setSoundOn, chain } = useStore();
  useEffect(() => { setMuted(!soundOn); }, [soundOn]);
  return (
    <div>
      <h1 className="t-display mb-4">我的</h1>

      <Pnl />

      <div className="surface" style={{ padding: 16, marginBottom: 16 }}>
        <div className="t-caption" style={{ color: 'var(--color-mist)', marginBottom: 10 }}>我的戰績</div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div><div className="t-hero-num t-num" style={{ fontSize: 26 }}>{plays}</div><div className="t-sub">開局</div></div>
          <div><div className="t-hero-num t-num" style={{ fontSize: 26 }}>{fmtMoney(spent)}</div><div className="t-sub">已花 USDT</div></div>
          <div><div className="t-hero-num t-num" style={{ fontSize: 26 }}>{fmtMoney(earned)}</div><div className="t-sub">已回購 USDT</div></div>
        </div>
      </div>

      <div className="surface" style={{ marginBottom: 16 }}>
        <button className="list-row" onClick={() => go('collection')}>
          <span className="icon-tile"><Icon name="wallet" size={20} /></span>
          <span style={{ flex: 1 }}>
            <span className="t-body" style={{ fontWeight: 600, display: 'block' }}>{connected ? walletName : '尚未連接錢包'}</span>
            <span className="t-sub t-num">{connected ? `${address} · 餘額 ${fmtMoney(balance)} USDT · ${chain.toUpperCase()}` : '連接錢包後即可開局'}</span>
          </span>
          <Icon name="chevron" size={18} />
        </button>
        {connected ? (
          <button className="list-row" onClick={disconnect}>
            <span className="icon-tile"><Icon name="logout" size={20} /></span>
            <span className="t-body" style={{ flex: 1, fontWeight: 600 }}>斷開錢包</span>
          </button>
        ) : null}
      </div>

      <div className="surface" style={{ marginBottom: 16 }}>
        <button className="list-row" onClick={() => go('records')}>
          <span className="icon-tile"><Icon name="history" size={20} /></span>
          <span className="t-body" style={{ flex: 1, fontWeight: 600 }}>開局紀錄</span>
          <Icon name="chevron" size={18} />
        </button>
        <button className="list-row" onClick={() => go('verify')}>
          <span className="icon-tile"><Icon name="shield" size={20} /></span>
          <span className="t-body" style={{ flex: 1, fontWeight: 600 }}>公平驗證</span>
          <Icon name="chevron" size={18} />
        </button>
        <button className="list-row" onClick={() => go('help')}>
          <span className="icon-tile"><Icon name="help" size={20} /></span>
          <span className="t-body" style={{ flex: 1, fontWeight: 600 }}>說明中心</span>
          <Icon name="chevron" size={18} />
        </button>
      </div>

      <div className="surface" style={{ padding: 4 }}>
        <div className="list-row">
          <span className="icon-tile"><Icon name="sound" size={20} /></span>
          <span style={{ flex: 1 }}>
            <span className="t-body" style={{ fontWeight: 600, display: 'block' }}>音效</span>
            <span className="t-sub">發牌、開包、贏輸提示音</span>
          </span>
          <button
            className="switch"
            role="switch"
            aria-checked={soundOn}
            aria-label="音效開關"
            onClick={() => setSoundOn(!soundOn)}
          />
        </div>
        <div className="list-row">
          <span className="icon-tile"><Icon name="motion" size={20} /></span>
          <span style={{ flex: 1 }}>
            <span className="t-body" style={{ fontWeight: 600, display: 'block' }}>動效</span>
            <span className="t-sub">關閉後全部改為淡入</span>
          </span>
          <button
            className="switch"
            role="switch"
            aria-checked={animOn}
            aria-label="動效開關"
            onClick={() => setAnimOn(!animOn)}
          />
        </div>
      </div>
    </div>
  );
}
