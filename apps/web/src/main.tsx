import '@fontsource-variable/archivo/wdth.css';
import './styles.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.js';
import { isRetryable } from './api.js';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: isRetryable },
    // Safe to repeat automatically because the API treats a repeated booking or
    // payment as the same one.
    mutations: { retry: isRetryable, retryDelay: 500 },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
