import { Schema, model, type Types } from 'mongoose';

export const DEPLOYMENT_ENVS = ['production', 'staging', 'development'] as const;
export type DeploymentEnv = (typeof DEPLOYMENT_ENVS)[number];

export const DEPLOYMENT_STATUSES = ['success', 'failed', 'rolled_back'] as const;
export type DeploymentStatus = (typeof DEPLOYMENT_STATUSES)[number];

export interface DeploymentDoc {
  _id: Types.ObjectId;
  serviceId: Types.ObjectId;
  eventId: string;
  env: DeploymentEnv;
  version: string;
  commitSha: string;
  author: string;
  message?: string;
  status: DeploymentStatus;
  deployedAt: Date;
  receivedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const deploymentSchema = new Schema<DeploymentDoc>(
  {
    serviceId: {
      type: Schema.Types.ObjectId,
      ref: 'Service',
      required: true,
    },
    eventId: {
      type: String,
      required: true,
    },
    env: {
      type: String,
      enum: DEPLOYMENT_ENVS,
      required: true,
    },
    version: {
      type: String,
      required: true,
    },
    commitSha: {
      type: String,
      required: true,
      lowercase: true,
    },
    author: {
      type: String,
      required: true,
    },
    message: {
      type: String,
      maxlength: 200,
    },
    status: {
      type: String,
      enum: DEPLOYMENT_STATUSES,
      required: true,
    },
    deployedAt: {
      type: Date,
      required: true,
    },
    receivedAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

deploymentSchema.index({ serviceId: 1, eventId: 1 }, { unique: true });
deploymentSchema.index({ serviceId: 1, deployedAt: -1 });
deploymentSchema.index({ deployedAt: -1 });

export const DeploymentModel = model<DeploymentDoc>('Deployment', deploymentSchema);
