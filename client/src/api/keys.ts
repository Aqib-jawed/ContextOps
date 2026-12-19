export const queryKeys = {
  me: ['auth', 'me'] as const,
  users: (params?: { cursor?: string | null; limit?: number }) => ['users', params ?? {}] as const,
  dashboard: ['dashboard', 'summary'] as const,
  services: (params?: { q?: string; tier?: number; cursor?: string | null }) =>
    ['services', params ?? {}] as const,
  service: (idOrSlug: string) => ['services', 'detail', idOrSlug] as const,
  serviceTimeline: (id: string, cursor?: string | null) =>
    ['services', 'timeline', id, cursor ?? null] as const,
  serviceImpact: (id: string) => ['services', 'impact', id] as const,
  graph: ['graph'] as const,
  incidents: (params?: Record<string, unknown>) => ['incidents', params ?? {}] as const,
  incident: (idOrNumber: string) => ['incidents', 'detail', idOrNumber] as const,
  deployments: (params?: Record<string, unknown>) => ['deployments', params ?? {}] as const,
  alerts: (params?: Record<string, unknown>) => ['alerts', params ?? {}] as const,
  publicStatus: ['public', 'status'] as const,
  ecosystem: ['public', 'ecosystem'] as const,
};
