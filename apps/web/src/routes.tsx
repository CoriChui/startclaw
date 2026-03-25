import { Routes, Route, Navigate } from 'react-router-dom';
import LoginPage from '@/pages/login';
import SignupPage from '@/pages/signup';
import AuthTestPage from '@/pages/auth-test';
import { DashboardLayout } from '@/layouts/dashboard-layout';
import DashboardPage from '@/pages/dashboard';
import SupportPage from '@/pages/dashboard-support';
import BotDetailPage from '@/pages/dashboard-bot-detail';
import AdminPage from '@/pages/dashboard-admin';
import MiniAppHistoryPage from '@/pages/miniapp-history';
import MiniAppAssistPage from '@/pages/miniapp-assist';
import OnboardPage from '@/pages/onboard';
import PlaygroundPage from '@/pages/playground';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/auth-test" element={<AuthTestPage />} />
      <Route path="/onboard" element={<OnboardPage />} />
      <Route path="/playground" element={<PlaygroundPage />} />
      <Route path="/miniapp/:deploymentId" element={<MiniAppHistoryPage />} />
      <Route path="/miniapp/:deploymentId/assist" element={<MiniAppAssistPage />} />
      <Route path="/dashboard" element={<DashboardLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="support" element={<SupportPage />} />
        <Route path="bots/:id" element={<BotDetailPage />} />
        <Route path="admin" element={<AdminPage />} />
      </Route>
    </Routes>
  );
}
