// Operator dashboard entry (/admin). Kept apart from the game app: its own page
// (admin.html), styles and code; it only shares the design tokens and the UI kit.
// Styles first: admin.css sets the cascade layer order before the UI kit's CSS arrives.
import './admin.css';
import './parts.css';
import './pin-locale';
import './unpin-locale';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installPressFeedback } from '../lib/press';
import AdminApp from './App';

installPressFeedback();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AdminApp />
  </StrictMode>,
);
