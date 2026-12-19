import { Schema, model, type Types } from 'mongoose';

export type WebhookKind = 'deployment' | 'alert';
export type WebhookDeliveryStatus = 'processing' | 'done';

export interface WebhookDeliveryDoc {
  _id: Types.ObjectId;
  serviceId: Types.ObjectId;
  kind: WebhookKind;
  eventId: string;
  status: WebhookDeliveryStatus;
  createdAt: Date;
}

const SEVEN_DAYS_SECONDS = 7 * 24 * 60 * 60;

const webhookDeliverySchema = new Schema<WebhookDeliveryDoc>({
  serviceId: {
    type: Schema.Types.ObjectId,
    ref: 'Service',
    required: true,
  },
  kind: {
    type: String,
    enum: ['deployment', 'alert'],
    required: true,
  },
  eventId: {
    type: String,
    required: true,
  },
  status: {
    type: String,
    enum: ['processing', 'done'],
    default: 'processing',
    required: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
    required: true,
  },
});

webhookDeliverySchema.index({ serviceId: 1, kind: 1, eventId: 1 }, { unique: true });
webhookDeliverySchema.index({ createdAt: 1 }, { expireAfterSeconds: SEVEN_DAYS_SECONDS });

export const WebhookDeliveryModel = model<WebhookDeliveryDoc>(
  'WebhookDelivery',
  webhookDeliverySchema,
);
