import { Navigate, Route, Routes } from 'react-router-dom';
import { RequireAuth } from './auth/AuthProvider.jsx';
import { AppShell } from './components/AppShell.jsx';
import { CockpitPage } from './pages/CockpitPage.jsx';
import { LeadDetailPage } from './pages/LeadDetailPage.jsx';
import { LeadsPage } from './pages/LeadsPage.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { OnboardingPage } from './pages/OnboardingPage.jsx';
import { PipelinePage } from './pages/PipelinePage.jsx';
import { SettingsPage } from './pages/SettingsPage.jsx';
import { StatsPage } from './pages/StatsPage.jsx';
import { TemplatesPage } from './pages/TemplatesPage.jsx';
import { TodayPage } from './pages/TodayPage.jsx';

function Protected({ children }) {
  return (
    <RequireAuth>
      <AppShell>{children}</AppShell>
    </RequireAuth>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/onboarding" element={<OnboardingPage />} />
      <Route path="/" element={<Protected><TodayPage /></Protected>} />
      <Route path="/leads" element={<Protected><LeadsPage /></Protected>} />
      <Route path="/leads/:id" element={<Protected><LeadDetailPage /></Protected>} />
      <Route path="/pipeline" element={<Protected><PipelinePage /></Protected>} />
      <Route path="/stats" element={<Protected><StatsPage /></Protected>} />
      <Route path="/cockpit" element={<Protected><CockpitPage /></Protected>} />
      <Route path="/templates" element={<Protected><TemplatesPage /></Protected>} />
      <Route path="/settings" element={<Protected><SettingsPage /></Protected>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
