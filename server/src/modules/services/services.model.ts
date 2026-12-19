import { Schema, model, type Types } from 'mongoose';
import type { EncryptedSecret } from '../../lib/crypto';
import { ROLES, type Role } from '../../lib/roles';

export interface EscalationStep {
  afterMinutes: number;
  notifyRole: Role;
}

export interface EscalationPolicy {
  steps: EscalationStep[];
}

export const DEFAULT_ESCALATION_STEPS: EscalationStep[] = [
  { afterMinutes: 5, notifyRole: 'member' },
  { afterMinutes: 15, notifyRole: 'admin' },
];

export interface ServiceDoc {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  description: string;
  repoUrl: string;
  owner: string;
  tier: 1 | 2 | 3;
  isPublic: boolean;
  dependsOn: Types.ObjectId[];
  webhookSecret?: EncryptedSecret;
  secretRotatedAt?: Date;
  escalationPolicy: EscalationPolicy;
  createdAt: Date;
  updatedAt: Date;
}

const encryptedSecretSchema = new Schema<EncryptedSecret>(
  {
    ciphertext: { type: String, required: true },
    iv: { type: String, required: true },
    tag: { type: String, required: true },
  },
  { _id: false },
);

const escalationStepSchema = new Schema<EscalationStep>(
  {
    afterMinutes: { type: Number, required: true, min: 1 },
    notifyRole: { type: String, enum: ROLES, required: true },
  },
  { _id: false },
);

const escalationPolicySchema = new Schema<EscalationPolicy>(
  {
    steps: {
      type: [escalationStepSchema],
      default: () => DEFAULT_ESCALATION_STEPS.map((step) => ({ ...step })),
    },
  },
  { _id: false },
);

const serviceSchema = new Schema<ServiceDoc>(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      minlength: 2,
      maxlength: 60,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      immutable: true,
      maxlength: 40,
    },
    description: {
      type: String,
      default: '',
      maxlength: 300,
    },
    repoUrl: {
      type: String,
      required: true,
      trim: true,
    },
    owner: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 60,
    },
    tier: {
      type: Number,
      enum: [1, 2, 3],
      required: true,
    },
    isPublic: {
      type: Boolean,
      default: false,
      required: true,
    },
    dependsOn: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Service' }],
      default: [],
    },
    webhookSecret: {
      type: encryptedSecretSchema,
      required: true,
      select: false,
    },
    secretRotatedAt: {
      type: Date,
    },
    escalationPolicy: {
      type: escalationPolicySchema,
      default: () => ({
        steps: DEFAULT_ESCALATION_STEPS.map((step) => ({ ...step })),
      }),
    },
  },
  {
    timestamps: true,
  },
);

export const ServiceModel = model<ServiceDoc>('Service', serviceSchema);
