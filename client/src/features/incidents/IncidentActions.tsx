import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, apiGet, apiPatch, apiPost } from '../../api/client';
import { queryKeys } from '../../api/keys';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { useToast } from '../../components/ui/Toast';
import { hasRequiredRole } from '../../lib/roles';
import type { Incident, User } from '../../types/api';

export function IncidentActions({
  incident,
  currentUser,
  onConflictMessage,
}: {
  incident: Incident;
  currentUser: User;
  onConflictMessage: (msg: string | null) => void;
}) {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const isAdmin = hasRequiredRole(currentUser.role, 'admin');

  const [resolveOpen, setResolveOpen] = useState(false);
  const [resolveMsg, setResolveMsg] = useState('');
  const [updateOpen, setUpdateOpen] = useState(false);
  const [updateMsg, setUpdateMsg] = useState('');
  const [isPublicUpdate, setIsPublicUpdate] = useState(false);

  const usersQuery = useQuery({
    queryKey: queryKeys.users({ limit: 100 }),
    queryFn: async () => (await apiGet<User[]>('/users?limit=100')).data,
    enabled: isAdmin,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.incident(incident.code) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.incident(incident.id) });
    void queryClient.invalidateQueries({ queryKey: ['incidents'] });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
  };

  const handleMutationError = (err: unknown, fallback: string) => {
    if (err instanceof ApiError && err.code === 'INVALID_TRANSITION') {
      const msg = 'This incident state changed on the server. Refetched the latest status.';
      onConflictMessage(msg);
      pushToast(msg, 'error');
      invalidate();
      return;
    }
    pushToast(err instanceof Error ? err.message : fallback, 'error');
  };

  const ackMutation = useMutation({
    mutationFn: async () => apiPost<Incident>(`/incidents/${incident.id}/ack`),
    onSuccess: () => {
      onConflictMessage(null);
      invalidate();
      pushToast('Incident acknowledged', 'success');
    },
    onError: (err) => handleMutationError(err, 'Failed to acknowledge incident'),
  });

  const resolveMutation = useMutation({
    mutationFn: async () =>
      apiPost<Incident>(`/incidents/${incident.id}/resolve`, {
        message: resolveMsg.trim() || undefined,
      }),
    onSuccess: () => {
      onConflictMessage(null);
      setResolveOpen(false);
      setResolveMsg('');
      invalidate();
      pushToast('Incident resolved', 'success');
    },
    onError: (err) => handleMutationError(err, 'Failed to resolve incident'),
  });

  const updateMutation = useMutation({
    mutationFn: async () =>
      apiPost<Incident>(`/incidents/${incident.id}/updates`, {
        message: updateMsg.trim(),
        public: isPublicUpdate,
      }),
    onSuccess: () => {
      setUpdateOpen(false);
      setUpdateMsg('');
      setIsPublicUpdate(false);
      invalidate();
      pushToast('Update posted', 'success');
    },
    onError: (err) => handleMutationError(err, 'Failed to post update'),
  });

  const assignMutation = useMutation({
    mutationFn: async (assigneeId: string | null) =>
      apiPatch<Incident>(`/incidents/${incident.id}/assignee`, { assigneeId }),
    onSuccess: () => {
      invalidate();
      pushToast('Assignee updated', 'success');
    },
    onError: (err) => handleMutationError(err, 'Failed to update assignee'),
  });

  const recomputeMutation = useMutation({
    mutationFn: async () => apiPost<Incident>(`/incidents/${incident.id}/suspects/recompute`),
    onSuccess: () => {
      invalidate();
      pushToast('Suspected changes recomputed', 'success');
    },
    onError: (err) => handleMutationError(err, 'Failed to recompute suspects'),
  });

  const canAck = incident.status === 'open';
  const canResolve = incident.status !== 'resolved';

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        disabled={!canAck}
        title={
          canAck
            ? 'Acknowledge incident and stop escalation'
            : `Cannot acknowledge from ${incident.status}`
        }
        loading={ackMutation.isPending}
        onClick={() => ackMutation.mutate()}
      >
        Acknowledge
      </Button>

      <Button
        variant="secondary"
        size="sm"
        disabled={!canResolve}
        title={canResolve ? 'Resolve incident and attached alerts' : 'Incident is already resolved'}
        onClick={() => setResolveOpen(true)}
      >
        Resolve
      </Button>

      <Button variant="secondary" size="sm" onClick={() => setUpdateOpen(true)}>
        Post update
      </Button>

      <Button
        variant="secondary"
        size="sm"
        loading={recomputeMutation.isPending}
        onClick={() => recomputeMutation.mutate()}
      >
        Recompute suspects
      </Button>

      {isAdmin ? (
        <div className="w-44">
          <Select
            label="Assignee"
            aria-label="Assignee"
            value={incident.assigneeId ?? ''}
            onChange={(e) => assignMutation.mutate(e.target.value || null)}
            options={[
              { value: '', label: 'Unassigned' },
              ...(usersQuery.data ?? []).map((u) => ({ value: u.id, label: u.name })),
            ]}
          />
        </div>
      ) : (
        <Button
          variant="ghost"
          size="sm"
          loading={assignMutation.isPending}
          onClick={() =>
            assignMutation.mutate(incident.assigneeId === currentUser.id ? null : currentUser.id)
          }
        >
          {incident.assigneeId === currentUser.id ? 'Unassign me' : 'Assign to me'}
        </Button>
      )}

      <Dialog open={resolveOpen} onClose={() => setResolveOpen(false)} title="Resolve incident">
        <div className="space-y-4">
          <Input
            label="Resolution note (optional)"
            value={resolveMsg}
            onChange={(e) => setResolveMsg(e.target.value)}
            placeholder="Rolled back release v2.9"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setResolveOpen(false)}>
              Cancel
            </Button>
            <Button loading={resolveMutation.isPending} onClick={() => resolveMutation.mutate()}>
              Confirm resolve
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={updateOpen} onClose={() => setUpdateOpen(false)} title="Post incident update">
        <div className="space-y-4">
          <Input
            label="Message"
            value={updateMsg}
            onChange={(e) => setUpdateMsg(e.target.value)}
            placeholder="Investigating elevated latency on checkout…"
          />
          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={isPublicUpdate}
              onChange={(e) => setIsPublicUpdate(e.target.checked)}
              className="h-4 w-4 accent-sky-500"
            />
            Visible on public status page
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setUpdateOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={updateMsg.trim().length === 0}
              loading={updateMutation.isPending}
              onClick={() => updateMutation.mutate()}
            >
              Post update
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
