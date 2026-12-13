// 儲值 by transfer: the account's own deposit address on the chosen network (QR Code, copy), what can
// be sent there and how long it takes. Anything sent to it on that network — from an exchange or any
// wallet — is added to this account's balance (config.money.networks[].personalAddresses).
// TRON addresses are "T…" and differ from the 0x ones on the other networks.
import type { MoneyConfigDTO, MoneyNetworkDTO } from '../../shared/api-types';
import { Button } from '../ui/Button';
import { Icon } from '../ui/icons';
import { Row, Section } from '../ui/List';
import { fmtMoney } from '../lib/format';
import { copyText, explorerAddressUrl, isTron, openExternal, tokenNames } from './money';
import { QrCode } from './QrCode';
import { t } from '../lib/i18n';

/** 0x12AE 561F 78be … / TXYZ opYR dj2D … — groups of four so the address is easy to check by eye. */
export function groupedAddress(a: string): string {
  const hex = /^0x/i.test(a);
  const body = hex ? a.slice(2) : a;
  const grouped = body.replace(/(.{4})(?=.)/g, '$1 ');
  return hex ? `0x${grouped}` : grouped;
}

/** Address card (QR Code, full address, copy) and the transfer details under it. */
export function PersonalAddress({ money, network, address }: { money: MoneyConfigDTO; network: MoneyNetworkDTO; address: string }) {
  const names = tokenNames(network);
  const tron = isTron(network);
  return (
    <>
      <Section>
        <div className="money-addr">
          <div className="money-qr">
            <QrCode value={address} label={t('你的專屬儲值地址 QR Code')} />
          </div>
          <div className="money-addr-text t-mono" aria-label={address}>
            {groupedAddress(address)}
          </div>
          <Button tone="gray" icon="copy" onClick={() => void copyText(address)}>
            {t('複製地址')}
          </Button>
          <div className="money-warn" role="note">
            <Icon name="exclamationmark.triangle" size={16} weight={2.2} />
            <span>
              {/* Exchanges only list TRON's main network, so the exchange hint is for real money only. */}
              {tron && !network.testTokens
                ? t('只能從 {chainName} 轉入 {names}，在交易所請選 TRON（TRC-20）。轉錯網路或轉其他幣，錢會拿不回來。', { chainName: network.chainName, names })
                : t('只能從 {chainName} 轉入 {names}。轉錯網路或轉其他幣，錢會拿不回來。', { chainName: network.chainName, names })}
            </span>
          </div>
        </div>
      </Section>
      <Section
        className="money-info"
        header={t('轉帳須知')}
        footer={t('網路確認約 {confirmations} 個區塊後，就會自動加到餘額，不用回報。{v}', {
          confirmations: network.confirmations,
          v: network.tokens.length > 1 ? t('每一種都以 1:1 算成 USDT。') : '',
        })}
      >
        <Row icon="globe" iconColor="var(--sys-orange)" title={t('網路')} detail={network.chainName} />
        <Row icon="banknote" iconColor="var(--win)" title={t('可以轉入')} detail={names} />
        <Row icon="arrow.down" iconColor="var(--tint)" title={t('最低儲值')} detail={t('{min} USDT', { min: fmtMoney(network.minDeposit ?? money.minDeposit) })} />
        <Row icon="clock" iconColor="var(--sys-teal)" title={t('到帳時間')} detail={t('通常幾分鐘')} />
        <Row
          icon="magnifyingglass"
          iconColor="var(--sys-gray)"
          title={t('查看轉進這個地址的紀錄')}
          trailing={<Icon name="arrow.up.right" size={16} weight={2} className="money-ext" />}
          onClick={() => openExternal(explorerAddressUrl(network, address))}
        />
      </Section>
    </>
  );
}
