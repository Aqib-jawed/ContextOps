import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ErrorState } from '../../components/ui/ErrorState';
import { Spinner } from '../../components/ui/Spinner';
import { hasRequiredRole } from '../../lib/roles';
import type { Role } from '../../types/api';
import { useAuth } from './auth-context';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <Spinner label="Checking session…" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return <>{children}</>;
}

export function RequireRole({
  minRole,
  fallback,
  children,
}: {
  minRole: Role;
  fallback?: ReactNode;
  children: ReactNode;
}) {
  const { user } = useAuth();

  if (!user || !hasRequiredRole(user.role, minRole)) {
    if (fallback !== undefined) {
      return <>{fallback}</>;
    }
    return (
      <ErrorState
        title="Access denied"
        message={`This section requires the ${minRole} role or higher.`}
      />
    );
  }

  return <>{children}</>;
}
