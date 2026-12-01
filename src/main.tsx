// Placeholder entry; the frontend platform agent replaces this with the app shell.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <main style={{ padding: 24, fontFamily: 'var(--font-sans)' }}>星匣</main>
  </StrictMode>,
);
