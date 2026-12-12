// App entry: global styles, preferences, press feedback, then the shell.
// Rendering waits for the starting language, so nothing flashes in the wrong one.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { applySettings } from './lib/settings';
import { installPressFeedback } from './lib/press';
import { installKeyboardInset } from './lib/viewport';
import { installAudioUnlock } from './lib/sound';
import { installStaleReload } from './lib/stale';
import { localeReady, t } from './lib/i18n';
import App from './app/App';

applySettings();
installPressFeedback();
installKeyboardInset();
installAudioUnlock();
installStaleReload();

void localeReady.then(() => {
  document.title = t('Voxa Bet');
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
