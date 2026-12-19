import { Schema, model, type Types } from 'mongoose';
import { INCIDENT_STATUSES, type IncidentStatus } from '../../lib/incident-state';
import { SEVERITIES, type Severity } from '../../lib/severity';

export const TIMELINE_EVENT_TYPES = [
  'incident_opened',
  'alert_attached',
  'severity_changed',
  'acknowledged',
  'assigned',
  'escalated',
  'update',
  'suspects_updated',
  'resolved',
] as const;

export type TimelineEventType = (typeof TIMELINE_EVENT_TYPES)[number];

export interface TimelineEntry {
  type: TimelineEventType;
  at: Date;
  actorId?: Types.ObjectId;
  message: string;
  public: boolean;
  meta?: Record<string, unknown>;
}

export interface SuspectedChange {
  deploymentId: Types.ObjectId;
  serviceId: Types.ObjectId;
  score: number;
  reasons: string[];
  breakdown: Record<string, unknown>;
}

export interface IncidentDoc {
  _id: Types.ObjectId;
  number: number;
  serviceId: Types.ObjectId;
  title: string;
  severity: Severity;
  status: IncidentStatus;
  active: boolean;
  assigneeId?: Types.ObjectId;
  startedAt: Date;
  acknowledgedAt?: Date;
  resolvedAt?: Date;
  escalationLevel: number;
  nextEscalationAt?: Date | null;
  timeline: TimelineEntry[];
  suspectedChanges: SuspectedChange[];
  suspectsComputedAt?: Date;
  algorithmVersion?: string;
  createdAt: Date;
  updatedAt: Date;
}

const timelineEntrySchema = new Schema<TimelineEntry>(
  {
    type: { type: String, enum: TIMELINE_EVENT_TYPES, required: true },
    at: { type: Date, required: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User' },
    message: { type: String, required: true },
    public: { type: Boolean, default: false, required: true },
    meta: { type: Schema.Types.Mixed },
  },
  { _id: false },
);

const suspectedChangeSchema = new Schema<SuspectedChange>(
  {
    deploymentId: { type: Schema.Types.ObjectId, ref: 'Deployment', required: true },
    serviceId: { type: Schema.Types.ObjectId, ref: 'Service', required: true },
    score: { type: Number, required: true },
    reasons: { type: [String], default: [] },
    breakdown: { type: Schema.Types.Mixed, default: () => ({}) },
  },
  { _id: false },
);

const incidentSchema = new Schema<IncidentDoc>(
  {
    number: { type: Number, required: true, unique: true },
    serviceId: { type: Schema.Types.ObjectId, ref: 'Service', required: true },
    title: { type: String, required: true },
    severity: { type: String, enum: SEVERITIES, required: true },
    status: { type: String, enum: INCIDENT_STATUSES, default: 'open', required: true },
    active: { type: Boolean, default: true, required: true },
    assigneeId: { type: Schema.Types.ObjectId, ref: 'User' },
    startedAt: { type: Date, required: true },
    acknowledgedAt: { type: Date },
    resolvedAt: { type: Date },
    escalationLevel: { type: Number, default: 0, required: true },
    nextEscalationAt: { type: Date, default: null },
    timeline: { type: [timelineEntrySchema], default: [] },
    suspectedChanges: { type: [suspectedChangeSchema], default: [] },
    suspectsComputedAt: { type: Date },
    algorithmVersion: { type: String },
  },
  { timestamps: true },
);

// Guarantees at most one active incident per service even under concurrent alert bursts.
incidentSchema.index({ serviceId: 1 }, { unique: true, partialFilterExpression: { active: true } });
incidentSchema.index({ status: 1, startedAt: -1 });
incidentSchema.index({ active: 1, status: 1, nextEscalationAt: 1 });

export const IncidentModel = model<IncidentDoc>('Incident', incidentSchema);
