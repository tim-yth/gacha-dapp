// Root: account boot, the navigation shell, and the global alert / banner hosts.
// Everything below the account is keyed on the language, so switching it redraws
// every screen at once (the signed-in account and the open tab stay as they are).
import { MotionConfig } from 'motion/react';
import { AccountProvider } from '../api/account';
import { AlertHost, BannerHost } from '../ui';
import { useFullMotion } from '../lib/motion';
import { useLocale } from '../lib/i18n';
import { Shell } from './Shell';

export default function App() {
  const full = useFullMotion();
  const locale = useLocale();
  return (
    <MotionConfig reducedMotion={full ? 'never' : 'always'}>
      <AccountProvider>
        <Shell key={locale} />
        <AlertHost key={`alert-${locale}`} />
        <BannerHost key={`banner-${locale}`} />
      </AccountProvider>
    </MotionConfig>
  );
}
