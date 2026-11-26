/* eslint-disable no-undef */
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import { ChakraProvider, ColorModeScript } from '@chakra-ui/react';
import { CacheProvider } from '@emotion/react'; // Add this
import createCache from '@emotion/cache'; // Add this
import 'react-rrule-generator/build/styles.css'; // Keep library base (minimal)
import theme from './theme';
import { installSessionGuard } from './utils/sessionGuard';

// Reacts to 'signed in on another device' (401 SESSION_*) and maintenance (503) for fetch + axios.
installSessionGuard();

const emotionCache = createCache({
  key: 'chakra-override', // Unique key
  prepend: true, // Crucial: Chakra loads FIRST, custom/later styles override
});

// Auto-recover if browser tries to load a stale Vite chunk after a deployment
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  window.location.reload();
});

window.addEventListener('error', (event) => {
  if (
    event?.message &&
    (event.message.includes('Failed to fetch dynamically imported module') ||
     event.message.includes('error loading dynamically imported module'))
  ) {
    const key = 'chunk_reload_ts';
    const last = sessionStorage.getItem(key);
    const now = Date.now();
    if (!last || now - Number(last) > 10000) {
      sessionStorage.setItem(key, String(now));
      window.location.reload();
    }
  }
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <CacheProvider value={emotionCache}>
      <ChakraProvider theme={theme}>
        <ColorModeScript initialColorMode={theme.config.initialColorMode} />
        <App />
      </ChakraProvider>
    </CacheProvider>
  </React.StrictMode>
);
