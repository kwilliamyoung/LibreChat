import { Model } from 'mongoose';
import agentAvailabilitySchema from '~/schema/availability';
import type { IAgentAvailability } from '~/schema/availability';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';

export function createAgentAvailabilityModel(
  mongoose: typeof import('mongoose'),
): Model<IAgentAvailability> {
  applyTenantIsolation(agentAvailabilitySchema);
  return (
    mongoose.models.AgentAvailability ||
    mongoose.model<IAgentAvailability>('AgentAvailability', agentAvailabilitySchema)
  );
}
