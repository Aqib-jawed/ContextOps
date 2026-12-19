import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearStoredToken } from '../lib/token';
import type { EcosystemData, PublicStatusResponse } from '../types/api';
import { Code0Page } from './Code0Page';
import { PublicHomePage } from './PublicHomePage';
import { StatusPage } from './StatusPage';

function makeJsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderPublic(element: React.ReactElement, initialPath = '/') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>{element}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const SAMPLE_ECOSYSTEM: EcosystemData = {
  disclaimer: 'Unofficial candidate project.',
  stages: ['Understand', 'Plan', 'Build', 'Deploy', 'Operate', 'Respond'],
  verifiedOfferings: [
    {
      name: 'CodeZero (Code0)',
      kind: 'product',
      description: 'AI workspace inside VS Code with multi-repository context.',
      officialUrl: 'https://www.frigga.cloud/codezero',
      stages: ['Understand', 'Plan', 'Build'],
      crossCutting: false,
      contextOpsFeature: 'Dependency graph + impact view',
      verified: true,
    },
    {
      name: 'Vörr AI',
      kind: 'product',
      description: 'Live engineering context from cloud, repos, deploys, and observability.',
      officialUrl: 'https://www.frigga.cloud/',
      stages: [],
      crossCutting: true,
      contextOpsFeature: 'Correlated timeline linking deploys to incidents',
      verified: true,
    },
  ],
  byStage: [
    {
      stage: 'Understand',
      items: [
        {
          name: 'CodeZero (Code0)',
          kind: 'product',
          description: 'AI workspace inside VS Code with multi-repository context.',
          officialUrl: 'https://www.frigga.cloud/codezero',
          stages: ['Understand', 'Plan', 'Build'],
          crossCutting: false,
          contextOpsFeature: 'Dependency graph + impact view',
          verified: true,
        },
      ],
    },
    { stage: 'Plan', items: [] },
    { stage: 'Build', items: [] },
    { stage: 'Deploy', items: [] },
    { stage: 'Operate', items: [] },
    { stage: 'Respond', items: [] },
  ],
  crossCutting: [
    {
      name: 'Vörr AI',
      kind: 'product',
      description: 'Live engineering context from cloud, repos, deploys, and observability.',
      officialUrl: 'https://www.frigga.cloud/',
      stages: [],
      crossCutting: true,
      contextOpsFeature: 'Correlated timeline linking deploys to incidents',
      verified: true,
    },
  ],
  moreFromFrigga: [
    {
      name: 'Juno',
      officialUrl: 'https://www.frigga.cloud/',
      verified: false,
      // Even if a backend accidentally returned a description, the UI must never render it.
      ...({ description: 'UNVERIFIED_SHOULD_NOT_RENDER' } as Record<string, unknown>),
    },
  ],
};

const SAMPLE_STATUS: PublicStatusResponse = {
  status: 'degraded',
  updatedAt: '2026-01-10T12:00:00.000Z',
  services: [{ name: 'Checkout API', slug: 'checkout-api', status: 'degraded' }],
  activeIncidents: [
    {
      code: 'INC-0010',
      serviceName: 'Checkout API',
      serviceSlug: 'checkout-api',
      title: 'Checkout API: degraded performance',
      severity: 'high',
      status: 'open',
      startedAt: '2026-01-10T11:50:00.000Z',
      resolvedAt: null,
      updates: [{ at: '2026-01-10T11:55:00.000Z', message: 'Investigating elevated latency.' }],
    },
  ],
  recentResolvedIncidents: [],
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Public portal, status, and Code0 pages', () => {
  it('renders ecosystem groups and never renders descriptions for verified:false items', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(makeJsonResponse({ data: SAMPLE_ECOSYSTEM }));

    renderPublic(<PublicHomePage />, '/');

    expect(await screen.findByText('CodeZero (Code0)')).toBeInTheDocument();
    expect(screen.getByText('Vörr AI')).toBeInTheDocument();
    expect(screen.getByText(/Dependency graph \+ impact view/)).toBeInTheDocument();
    expect(screen.getByText('Juno')).toBeInTheDocument();
    expect(screen.getByText(/unofficial candidate project/i)).toBeInTheDocument();
    expect(screen.queryByText('UNVERIFIED_SHOULD_NOT_RENDER')).not.toBeInTheDocument();
  });

  it('renders public status without authentication and shows public updates only', async () => {
    clearStoredToken();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(makeJsonResponse({ data: SAMPLE_STATUS }));

    renderPublic(<StatusPage />, '/status');

    expect(await screen.findByText('Degraded performance on some services')).toBeInTheDocument();
    expect(screen.getByText('Checkout API: degraded performance')).toBeInTheDocument();
    expect(screen.getByText('Investigating elevated latency.')).toBeInTheDocument();
  });

  it('renders docs/CODE0_LOG.md markdown on /code0', () => {
    renderPublic(<Code0Page />, '/code0');

    expect(screen.getByRole('heading', { name: 'Built with Code0' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Code0 Usage Log' })).toBeInTheDocument();
  });
});
