import { Routes, Route, Navigate } from 'react-router-dom';
import LoginPage from '@/pages/login';
import SignupPage from '@/pages/signup';
import AuthTestPage from '@/pages/auth-test';
import { DashboardLayout } from '@/layouts/dashboard-layout';
import DashboardPage from '@/pages/dashboard';
import SkillsPage from '@/pages/dashboard-skills';
import SupportPage from '@/pages/dashboard-support';
import BotDetailPage from '@/pages/dashboard-bot-detail';
import AdminPage from '@/pages/dashboard-admin';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/auth-test" element={<AuthTestPage />} />
      <Route path="/dashboard" element={<DashboardLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="skills" element={<SkillsPage />} />
        <Route path="support" element={<SupportPage />} />
        <Route path="bots/:id" element={<BotDetailPage />} />
        <Route path="admin" element={<AdminPage />} />
      </Route>
    </Routes>
  );
}
