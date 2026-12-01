// App entry: global styles, preferences, press feedback, then the shell.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { applySettings } from './lib/settings';
import { installPressFeedback } from './lib/press';
import { installKeyboardInset } from './lib/viewport';
import App from './app/App';

applySettings();
installPressFeedback();
installKeyboardInset();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
