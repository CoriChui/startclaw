// StartClaw Web
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, useLocation } from 'react-router-dom';
import { ThemeProvider } from '@/components/theme-provider';
import { AuthProvider } from '@/lib/auth-context';
import { ErrorBoundary } from '@/components/error-boundary';
import { CrispChat } from '@/components/crisp-chat';
import { AppRoutes } from '@/routes';
import { captureFbclid } from '@/lib/meta-cookies';
import { captureUtmParams } from '@/lib/utm';
import { trackPageView } from '@/lib/tracking';
import './app/globals.css';

// Capture ad click params from landing URL before SPA navigation loses them
captureFbclid();
captureUtmParams();

function RouteTracker() {
  const location = useLocation();
  useEffect(() => {
    trackPageView(location.pathname + location.search);
  }, [location]);
  return null;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <RouteTracker />
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
          <AuthProvider>
            <AppRoutes />
            <CrispChat />
          </AuthProvider>
        </ThemeProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
);
