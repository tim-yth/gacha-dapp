// Root: account boot, the navigation shell, and the global alert / banner hosts.
import { MotionConfig } from 'motion/react';
import { AccountProvider } from '../api/account';
import { AlertHost, BannerHost } from '../ui';
import { useFullMotion } from '../lib/motion';
import { Shell } from './Shell';

export default function App() {
  const full = useFullMotion();
  return (
    <MotionConfig reducedMotion={full ? 'never' : 'always'}>
      <AccountProvider>
        <Shell />
        <AlertHost />
        <BannerHost />
      </AccountProvider>
    </MotionConfig>
  );
}
