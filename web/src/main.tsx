import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { bootTelegram } from './telegram';
import { ToastProvider } from './ui/Toast';
import './theme.css';

// Inside Telegram the app waits (up to ~3 s) for telegram-web-app.js, so the first render already
// sees initData and the theme; in a plain browser it renders at once and never touches telegram.org.
void bootTelegram().finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <BrowserRouter>
        <ToastProvider>
          <App />
        </ToastProvider>
      </BrowserRouter>
    </StrictMode>,
  );
});
