import { Schema } from 'mongoose';

export interface IAgentAvailabilityWindow {
  days: number[];
  start: string;
  end: string;
}

export interface IAgentAvailability {
  agent_id: string;
  tenantId?: string;
  subjectType: 'everyone' | 'group' | 'user';
  subjectId?: string;
  mode: 'always' | 'windows' | 'never';
  timezone?: string;
  windows?: IAgentAvailabilityWindow[];
  updatedBy?: string;
}

const windowSchema = new Schema<IAgentAvailabilityWindow>(
  {
    days: { type: [Number], required: true },
    start: { type: String, required: true },
    end: { type: String, required: true },
  },
  { _id: false },
);

const agentAvailabilitySchema = new Schema<IAgentAvailability>(
  {
    agent_id: { type: String, required: true, index: true },
    tenantId: { type: String, index: true },
    subjectType: { type: String, enum: ['everyone', 'group', 'user'], required: true },
    subjectId: { type: String },
    mode: { type: String, enum: ['always', 'windows', 'never'], required: true },
    timezone: { type: String },
    windows: { type: [windowSchema], default: undefined },
    updatedBy: { type: String },
  },
  { timestamps: true },
);

agentAvailabilitySchema.index(
  { agent_id: 1, tenantId: 1, subjectType: 1, subjectId: 1 },
  { unique: true },
);

export default agentAvailabilitySchema;
