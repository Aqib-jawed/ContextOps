import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ApiError, apiPost } from '../../api/client';
import { queryKeys } from '../../api/keys';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { useToast } from '../../components/ui/Toast';
import type { Service, ServiceWithSecret } from '../../types/api';
import { SecretOncePanel } from './SecretOncePanel';

export function CreateServiceDialog({
  open,
  onClose,
  allServices,
}: {
  open: boolean;
  onClose: () => void;
  allServices: Service[];
}) {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [repoUrl, setRepoUrl] = useState('https://github.com/contextops/');
  const [owner, setOwner] = useState('');
  const [tier, setTier] = useState<'1' | '2' | '3'>('1');
  const [isPublic, setIsPublic] = useState(true);
  const [dependsOn, setDependsOn] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);

  const resetAndClose = () => {
    setName('');
    setSlug('');
    setDescription('');
    setRepoUrl('https://github.com/contextops/');
    setOwner('');
    setTier('1');
    setIsPublic(true);
    setDependsOn([]);
    setFieldErrors({});
    setFormError(null);
    setCreatedSecret(null);
    onClose();
  };

  const mutation = useMutation({
    mutationFn: async () => {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        description: description.trim(),
        repoUrl: repoUrl.trim(),
        owner: owner.trim(),
        tier: Number(tier),
        isPublic,
        dependsOn,
      };
      if (slug.trim().length > 0) {
        payload.slug = slug.trim();
      }
      return (await apiPost<ServiceWithSecret>('/services', payload)).data;
    },
    onSuccess: (created) => {
      setCreatedSecret(created.webhookSecret);
      void queryClient.invalidateQueries({ queryKey: ['services'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.graph });
      pushToast(`Created service ${created.slug}`, 'success');
    },
    onError: (err: unknown) => {
      if (err instanceof ApiError) {
        setFieldErrors(err.getFieldErrors());
        setFormError(err.message);
      } else {
        setFormError('Failed to create service');
      }
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const errors: Record<string, string> = {};
    if (name.trim().length < 2) errors.name = 'Name must be at least 2 characters';
    if (owner.trim().length < 2) errors.owner = 'Owner must be at least 2 characters';
    if (!repoUrl.trim().startsWith('https://')) errors.repoUrl = 'Repository URL must use https://';
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    mutation.mutate();
  };

  const toggleDep = (id: string) => {
    setDependsOn((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  return (
    <Dialog
      open={open}
      onClose={resetAndClose}
      title={createdSecret ? 'Save webhook secret' : 'New service'}
      description={
        createdSecret
          ? 'Store this secret in your CI/monitoring tool.'
          : 'Register a service in the dependency catalog.'
      }
    >
      {createdSecret ? (
        <SecretOncePanel secret={createdSecret} onDone={resetAndClose} />
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-3">
          {formError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-300"
            >
              {formError}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={fieldErrors.name}
              placeholder="Billing API"
            />
            <Input
              label="Slug (optional)"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              error={fieldErrors.slug}
              placeholder="billing-api"
            />
          </div>

          <Input
            label="Repository URL"
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            error={fieldErrors.repoUrl}
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Owner"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              error={fieldErrors.owner}
              placeholder="Billing Team"
            />
            <Select
              label="Tier"
              value={tier}
              onChange={(e) => setTier(e.target.value as '1' | '2' | '3')}
              options={[
                { value: '1', label: 'Tier 1 (Critical)' },
                { value: '2', label: 'Tier 2 (Important)' },
                { value: '3', label: 'Tier 3 (Supporting)' },
              ]}
            />
          </div>

          <Input
            label="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            error={fieldErrors.description}
          />

          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
              className="h-4 w-4 rounded border-border bg-canvas accent-sky-500"
            />
            Show on public status page
          </label>

          {allServices.length > 0 && (
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium text-text">Depends on (upstream)</legend>
              <div className="grid max-h-32 grid-cols-2 gap-1.5 overflow-y-auto rounded-lg border border-border bg-canvas p-2">
                {allServices.map((svc) => (
                  <label key={svc.id} className="flex items-center gap-2 text-xs text-text">
                    <input
                      type="checkbox"
                      checked={dependsOn.includes(svc.id)}
                      onChange={() => toggleDep(svc.id)}
                      className="h-3.5 w-3.5 accent-sky-500"
                    />
                    <span className="truncate">{svc.slug}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={resetAndClose}>
              Cancel
            </Button>
            <Button type="submit" loading={mutation.isPending}>
              Create service
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
