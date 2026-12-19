import { Schema, model, type Types } from 'mongoose';
import { SEVERITIES, type Severity } from '../../lib/severity';

export const ALERT_STATUSES = ['open', 'resolved'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

export interface AlertDoc {
  _id: Types.ObjectId;
  serviceId: Types.ObjectId;
  fingerprint: string;
  title: string;
  message?: string;
  source: string;
  labels: Record<string, string>;
  severity: Severity;
  severityRank: number;
  count: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
  status: AlertStatus;
  resolvedAt?: Date;
  incidentId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const alertSchema = new Schema<AlertDoc>(
  {
    serviceId: {
      type: Schema.Types.ObjectId,
      ref: 'Service',
      required: true,
    },
    fingerprint: {
      type: String,
      required: true,
    },
    title: {
      type: String,
      required: true,
    },
    message: {
      type: String,
      maxlength: 500,
    },
    source: {
      type: String,
      required: true,
    },
    labels: {
      type: Schema.Types.Mixed,
      default: () => ({}),
    },
    severity: {
      type: String,
      enum: SEVERITIES,
      required: true,
    },
    severityRank: {
      type: Number,
      min: 1,
      max: 4,
      required: true,
    },
    count: {
      type: Number,
      min: 1,
      default: 1,
      required: true,
    },
    firstSeenAt: {
      type: Date,
      required: true,
    },
    lastSeenAt: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ALERT_STATUSES,
      default: 'open',
      required: true,
    },
    resolvedAt: {
      type: Date,
    },
    incidentId: {
      type: Schema.Types.ObjectId,
      ref: 'Incident',
    },
  },
  {
    timestamps: true,
  },
);

// Only one open alert per (serviceId, fingerprint); resolved alerts do not block future recurrences.
alertSchema.index(
  { serviceId: 1, fingerprint: 1 },
  { unique: true, partialFilterExpression: { status: 'open' } },
);
alertSchema.index({ serviceId: 1, lastSeenAt: -1 });
alertSchema.index({ incidentId: 1 });

export const AlertModel = model<AlertDoc>('Alert', alertSchema);
