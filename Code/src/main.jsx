/* eslint-disable no-undef */
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';
// Remove: import 'bootstrap/dist/css/bootstrap.min.css';
import { ChakraProvider, ColorModeScript } from '@chakra-ui/react';
import { CacheProvider } from '@emotion/react'; // Add this
import createCache from '@emotion/cache'; // Add this
import 'react-rrule-generator/build/styles.css'; // Keep library base (minimal)
import theme from './theme';

const emotionCache = createCache({
  key: 'chakra-override', // Unique key
  prepend: true, // Crucial: Chakra loads FIRST, custom/later styles override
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