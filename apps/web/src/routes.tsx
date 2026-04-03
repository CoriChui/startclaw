import { useLayoutEffect, useRef } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import LoginPage from '@/pages/login';
import SignupPage from '@/pages/signup';
import ForgotPasswordPage from '@/pages/forgot-password';
import ResetPasswordPage from '@/pages/reset-password';
import AuthTestPage from '@/pages/auth-test';
import { DashboardLayout } from '@/layouts/dashboard-layout';
import DashboardPage from '@/pages/dashboard';
import SupportPage from '@/pages/dashboard-support';
import BotDetailPage from '@/pages/dashboard-bot-detail';
import AdminPage from '@/pages/dashboard-admin';
import MiniAppHistoryPage from '@/pages/miniapp-history';
import MiniAppAssistPage from '@/pages/miniapp-assist';
import OnboardPage from '@/pages/onboard';
import ActivatePage from '@/pages/activate';
import PlaygroundPage from '@/pages/playground';
import ThankYouPage from '@/pages/thank-you';

function FadeOnNavigate({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const ref = useRef<HTMLDivElement>(null);
  const isFirst = useRef(true);

  useLayoutEffect(() => {
    if (isFirst.current) {
      isFirst.current = false;
      return;
    }
    // Skip animation for auth redirects — hard reload handles these
    if (
      location.pathname === '/login' ||
      location.pathname === '/signup' ||
      location.pathname === '/forgot-password' ||
      location.pathname === '/reset-password'
    )
      return;

    ref.current?.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 200,
      easing: 'ease-out',
    });
  }, [location.pathname]);

  return <div ref={ref}>{children}</div>;
}

export function AppRoutes() {
  return (
    <FadeOnNavigate>
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/auth-test" element={<AuthTestPage />} />
        <Route path="/activate" element={<ActivatePage />} />
        <Route path="/onboard" element={<OnboardPage />} />
        <Route path="/playground" element={<PlaygroundPage />} />
        <Route path="/thank-you" element={<ThankYouPage />} />
        <Route path="/miniapp/:deploymentId" element={<MiniAppHistoryPage />} />
        <Route path="/miniapp/:deploymentId/assist" element={<MiniAppAssistPage />} />
        <Route path="/dashboard" element={<DashboardLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="support" element={<SupportPage />} />
          <Route path="bots/:id" element={<BotDetailPage />} />
          <Route path="admin" element={<AdminPage />} />
        </Route>
      </Routes>
    </FadeOnNavigate>
  );
}
