export type Role = 'viewer' | 'member' | 'admin';
export type Severity = 'low' | 'medium' | 'high' | 'critical';
export type HealthStatus = 'healthy' | 'degraded' | 'down';
export type IncidentStatus = 'open' | 'acknowledged' | 'resolved';
export type AlertStatus = 'open' | 'resolved';
export type DeploymentEnv = 'production' | 'staging' | 'development';
export type DeploymentStatus = 'success' | 'failed' | 'rolled_back';

export interface ApiFieldDetail {
  path: string;
  message: string;
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: ApiFieldDetail[] | Record<string, unknown> | unknown;
    requestId: string;
  };
}

export interface ApiResponse<T, M = Record<string, unknown>> {
  data: T;
  meta?: M;
}

export interface CursorMeta {
  nextCursor: string | null;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthPayload {
  user: User;
  token: string;
}

export interface EscalationStep {
  afterMinutes: number;
  notifyRole: 'member' | 'admin';
}

export interface EscalationPolicy {
  steps: EscalationStep[];
}

export interface Service {
  id: string;
  name: string;
  slug: string;
  description: string;
  repoUrl: string;
  owner: string;
  tier: 1 | 2 | 3;
  isPublic: boolean;
  dependsOn: string[];
  secretRotatedAt: string | null;
  escalationPolicy: EscalationPolicy;
  health?: HealthStatus;
  activeIncidentId?: string | null;
  activeIncidentNumber?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceWithSecret extends Service {
  webhookSecret: string;
}

export interface Deployment {
  id: string;
  serviceId: string;
  eventId: string;
  env: DeploymentEnv;
  version: string;
  commitSha: string;
  author: string;
  message: string | null;
  status: DeploymentStatus;
  deployedAt: string;
  receivedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface Alert {
  id: string;
  serviceId: string;
  fingerprint: string;
  title: string;
  message: string | null;
  source: string;
  labels: Record<string, string>;
  severity: Severity;
  severityRank: number;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  status: AlertStatus;
  resolvedAt: string | null;
  incidentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceSummary {
  id: string;
  name: string;
  slug: string;
}

export interface TimelineEntry {
  type:
    | 'incident_opened'
    | 'alert_attached'
    | 'severity_changed'
    | 'acknowledged'
    | 'assigned'
    | 'escalated'
    | 'update'
    | 'suspects_updated'
    | 'resolved';
  at: string;
  actorId: string | null;
  message: string;
  public: boolean;
  meta: Record<string, unknown> | null;
}

export interface SuspectedChange {
  deploymentId: string;
  serviceId: string;
  score: number;
  reasons: string[];
  breakdown: {
    minutesBefore?: number;
    hops?: number;
    timeScore?: number;
    graphScore?: number;
  };
  deployment?: {
    version: string;
    commitSha: string;
    author: string;
    deployedAt: string;
  };
  service?: ServiceSummary;
}

export interface Incident {
  id: string;
  number: number;
  code: string;
  serviceId: string;
  service?: ServiceSummary;
  title: string;
  severity: Severity;
  status: IncidentStatus;
  active: boolean;
  assigneeId: string | null;
  startedAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  escalationLevel: number;
  nextEscalationAt: string | null;
  timeline: TimelineEntry[];
  suspectedChanges: SuspectedChange[];
  suspectsComputedAt: string | null;
  algorithmVersion: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceTimelineItem {
  type: 'deployment' | 'alert' | 'incident';
  at: string;
  title: string;
  detail: string;
  refId: string;
  severity?: Severity;
}

export interface ImpactNode {
  id: string;
  slug: string;
  name: string;
  hops: number;
  health: HealthStatus;
}

export interface ServiceImpact {
  upstream: ImpactNode[];
  downstream: ImpactNode[];
  downstreamAtRisk: number;
}

export interface GraphData {
  nodes: Array<{ id: string; slug: string; name: string; tier: 1 | 2 | 3; isPublic: boolean }>;
  edges: Array<{ from: string; to: string }>;
}

export interface DashboardSummary {
  openIncidentsBySeverity: Record<Severity, number>;
  servicesByHealth: Record<HealthStatus, number>;
  recentDeployments: Array<{
    id: string;
    serviceId: string;
    service: ServiceSummary | null;
    env: string;
    version: string;
    commitSha: string;
    author: string;
    status: string;
    deployedAt: string;
  }>;
  recentIncidents: Array<{
    id: string;
    number: number;
    code: string;
    serviceId: string;
    service: ServiceSummary | null;
    title: string;
    severity: Severity;
    status: IncidentStatus;
    active: boolean;
    startedAt: string;
    resolvedAt: string | null;
  }>;
  mttrMinutes30d: number | null;
  rawAlertEvents24h: number;
  uniqueAlerts24h: number;
  noiseReductionPercent: number;
}

export interface PublicStatusIncident {
  code: string;
  serviceName: string;
  serviceSlug: string;
  title: string;
  severity: Severity;
  status: IncidentStatus;
  startedAt: string;
  resolvedAt: string | null;
  updates: Array<{ at: string; message: string }>;
}

export interface PublicStatusResponse {
  status: HealthStatus;
  updatedAt: string;
  services: Array<{ name: string; slug: string; status: HealthStatus }>;
  activeIncidents: PublicStatusIncident[];
  recentResolvedIncidents: PublicStatusIncident[];
}

export interface VerifiedOffering {
  name: string;
  kind: 'product' | 'service';
  description: string;
  officialUrl: string;
  stages: string[];
  crossCutting: boolean;
  contextOpsFeature?: string;
  verified: true;
}

export interface UnverifiedOffering {
  name: string;
  officialUrl: string;
  verified: false;
}

export interface EcosystemData {
  disclaimer: string;
  stages: string[];
  verifiedOfferings: VerifiedOffering[];
  byStage: Array<{ stage: string; items: VerifiedOffering[] }>;
  crossCutting: VerifiedOffering[];
  moreFromFrigga: UnverifiedOffering[];
}
