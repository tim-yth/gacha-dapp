import { Page } from '../app/Page';
import { Button, EmptyState } from '../ui';
import { switchTab } from '../app/nav';

export default function NotFound() {
  return (
    <Page title="找不到這一頁">
      <EmptyState
        icon="questionmark.circle"
        title="找不到這一頁"
        message="網址可能打錯了，或這一頁已經不在了。"
        action={<Button tone="gray" onClick={() => switchTab('home', { popToRoot: true })}>回首頁</Button>}
      />
    </Page>
  );
}
