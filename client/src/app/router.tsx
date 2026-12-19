import { Route, Routes } from 'react-router-dom';
import { AppLayout } from '../components/layout/AppLayout';
import { PublicLayout } from '../components/layout/PublicLayout';
import { Card } from '../components/ui/Card';
import { RequireAuth, RequireRole } from '../features/auth/guards';
import { DashboardPage } from '../pages/DashboardPage';
import { IncidentDetailPage } from '../pages/IncidentDetailPage';
import { IncidentsPage } from '../pages/IncidentsPage';
import { LoginPage } from '../pages/LoginPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { PublicHomePage } from '../pages/PublicHomePage';
import { RegisterPage } from '../pages/RegisterPage';
import { ServiceDetailPage } from '../pages/ServiceDetailPage';
import { ServicesPage } from '../pages/ServicesPage';
import { UsersPage } from '../pages/UsersPage';

function ComingSoonPage({ title, phase }: { title: string; phase: number }) {
  return (
    <Card className="max-w-lg">
      <h1 className="text-xl font-semibold text-text">{title}</h1>
      <p className="mt-2 text-sm text-muted">Scheduled for Phase {phase}.</p>
    </Card>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route path="/" element={<PublicHomePage />} />
        <Route path="/status" element={<ComingSoonPage title="Public Status" phase={13} />} />
        <Route path="/code0" element={<ComingSoonPage title="Code0 Log" phase={13} />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>

      <Route
        path="/app"
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="services" element={<ServicesPage />} />
        <Route path="services/:slug" element={<ServiceDetailPage />} />
        <Route path="incidents" element={<IncidentsPage />} />
        <Route path="incidents/:number" element={<IncidentDetailPage />} />
        <Route path="graph" element={<ComingSoonPage title="Dependency Graph" phase={13} />} />
        <Route path="demo" element={<ComingSoonPage title="Demo Lab" phase={13} />} />
        <Route
          path="users"
          element={
            <RequireRole minRole="admin">
              <UsersPage />
            </RequireRole>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
