import { Page } from '../app/Page';
import { Button, EmptyState } from '../ui';
import { switchTab } from '../app/nav';
import { t } from '../lib/i18n';

export default function NotFound() {
  return (
    <Page title={t('找不到這一頁')}>
      <EmptyState
        icon="questionmark.circle"
        title={t('找不到這一頁')}
        message={t('網址可能打錯了，或這一頁已經不在了。')}
        action={<Button tone="gray" onClick={() => switchTab('home', { popToRoot: true })}>{t('回首頁')}</Button>}
      />
    </Page>
  );
}
