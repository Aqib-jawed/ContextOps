import { Route, Routes } from 'react-router-dom';
import { AppLayout } from '../components/layout/AppLayout';
import { PublicLayout } from '../components/layout/PublicLayout';
import { RequireAuth, RequireRole } from '../features/auth/guards';
import { Code0Page } from '../pages/Code0Page';
import { DashboardPage } from '../pages/DashboardPage';
import { DemoLabPage } from '../pages/DemoLabPage';
import { GraphPage } from '../pages/GraphPage';
import { IncidentDetailPage } from '../pages/IncidentDetailPage';
import { IncidentsPage } from '../pages/IncidentsPage';
import { LoginPage } from '../pages/LoginPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { PublicHomePage } from '../pages/PublicHomePage';
import { RegisterPage } from '../pages/RegisterPage';
import { ServiceDetailPage } from '../pages/ServiceDetailPage';
import { ServicesPage } from '../pages/ServicesPage';
import { StatusPage } from '../pages/StatusPage';
import { UsersPage } from '../pages/UsersPage';

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route path="/" element={<PublicHomePage />} />
        <Route path="/status" element={<StatusPage />} />
        <Route path="/code0" element={<Code0Page />} />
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
        <Route path="graph" element={<GraphPage />} />
        <Route path="demo" element={<DemoLabPage />} />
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
