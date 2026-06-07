import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { SPACETIME_TOKEN_STORAGE_KEY, SpacetimeMultiplayerTransport } from '@/multiplayer/spacetimeClient';
import { App } from '@/presence-ui/App';

import '@/presence-globals.css';

const root = document.getElementById('root');
if (!root) {
  throw new Error('Presence root element not found');
}

const token = window.localStorage.getItem(SPACETIME_TOKEN_STORAGE_KEY) ?? undefined;
const transport = new SpacetimeMultiplayerTransport({
  uri: import.meta.env.VITE_SPACETIME_URI ?? 'http://127.0.0.1:3000',
  databaseName: import.meta.env.VITE_SPACETIME_DATABASE ?? 'desktop-companion-presence',
  token,
});

createRoot(root).render(
  <StrictMode>
    <App transport={transport} />
  </StrictMode>,
);
