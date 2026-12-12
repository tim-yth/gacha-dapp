// 玩法說明: plain-language answers, one tap to expand each.
import type { ReactNode } from 'react';
import { Page } from '../app/Page';
import { push } from '../app/nav';
import { Icon } from '../ui/icons';
import { List, Row, Section } from '../ui/List';
import { useAccount } from '../api/account';
import './account.css';
import { t } from '../lib/i18n';

function Q({ q, children, open }: { q: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="help-q" open={open}>
      <summary>
        <span>{q}</span>
        <Icon name="chevron.right" size={15} weight={2.4} className="help-chev" />
      </summary>
      {children}
    </details>
  );
}

export default function Help() {
  const { config } = useAccount();
  const hours = config?.buybackHours ?? 72;
  const testnet = config?.mode !== 'mainnet';

  return (
    <Page title={t('玩法說明')} width="reading">
      <List>
        <Section header={t('開始玩')}>
          <Q q={t('一局是怎麼進行的？')} open>
            <p>{t('選一款遊戲、設定金額，按「開始」。遊戲結果會給出一個倍率，例如贏了 2.00x、平手 1.00x、輸了 0x。')}</p>
            <p>{t('每一局結束都會開出一張收藏卡，卡的回購價 = 你的金額 × 這局的倍率。')}</p>
          </Q>
          <Q q={t('收藏卡可以做什麼？')}>
            <p>{t('卡在「收藏 › 可賣回」裡，{hours} 小時內可以照回購價賣回，錢會直接回到餘額；時間到還沒賣的卡會自動賣回。', { hours })}</p>
            <p>{t('開卡時按「放進收藏」，卡會留在「收藏 › 可賣回」，72 小時內隨時都能賣回，時間到會自動賣回。')}</p>
          </Q>
          <Q q={t('超過 {hours} 小時沒賣回會怎樣？', { hours })}>
            <p>{t('賣回的期限就過了，卡會留在你的收藏裡，但不能再換回餘額。快到期的卡會用橘色、紅色倒數提醒你。')}</p>
          </Q>
          <Q q={t('可以一次賣回全部嗎？')}>
            <p>{t('可以。在「收藏」或首頁的提醒卡按「全部賣回」。如果你希望每局結束就直接賣回，到「帳戶 › 開卡後自動賣回」打開。')}</p>
          </Q>
          <Q q={t('卡的稀有度代表什麼？')}>
            <p>{t('稀有度跟這局的倍率有關：倍率越高，開出的卡越稀有。真正的價值看卡上的回購價。')}</p>
          </Q>
        </Section>

        <Section header={t('機率與公平')}>
          <Q q={t('RTP 是什麼？')}>
            <p>{t('RTP 是長期平均下來，每投入 100 會回到你手上多少。例如 RTP 99.00%，代表長期平均每 100 會回來 99。')}</p>
            <p>{t('每款遊戲的 RTP 都寫在遊戲右上角的「i」裡。這是長期平均，單看幾局會有起伏。')}</p>
          </Q>
          <Q q={t('怎麼知道結果沒有被動手腳？')}>
            <p>{t('每一局的結果，在你按下開始之前就由「伺服器種子」和「你的種子」決定好了。開始前你看得到伺服器種子的指紋，換新種子時才公開原文。')}</p>
            <p>{t('公開後，在「紀錄」點任一局，按「驗算這一局」，就會用公開的種子在你的手機上重算一次，結果一致才會打勾。')}</p>
          </Q>
        </Section>

        <Section header={t('帳號與錢包')}>
          <Q q={t('不連錢包也能玩嗎？')}>
            <p>{t('可以。第一次打開就會幫你建立一個訪客帳號，直接開始玩。訪客的進度只存在這台裝置上。')}</p>
          </Q>
          <Q q={t('連接錢包要付費嗎？')}>
            <p>{t('不用。連接時錢包會請你簽一段文字，只用來確認你是錢包主人，不會送出交易，也不會產生任何費用。')}</p>
          </Q>
          {testnet ? (
            <Q q={t('「測試網」是什麼意思？')}>
              <p>{t('現在是測試版本，餘額是測試額度，只能用來試玩，不能提領。用完了可以在「儲值」免費再領。')}</p>
            </Q>
          ) : null}
        </Section>

        <Section>
          <Row icon="checkmark.shield" iconColor="var(--sys-green)" title={t('公平驗證')} chevron onClick={() => push('/fairness')} />
        </Section>
      </List>
    </Page>
  );
}
