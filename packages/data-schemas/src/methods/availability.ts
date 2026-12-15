import type { IAgentAvailability } from '~/schema/availability';
import { createAgentAvailabilityModel } from '~/models/availability';

type StoredRule = {
  agent_id: string;
  subjectType: 'everyone' | 'group' | 'user';
  subjectId?: string;
  mode: 'always' | 'windows' | 'never';
  timezone?: string;
  windows?: Array<{ days: number[]; start: string; end: string }>;
  name?: string;
  email?: string;
};

function toRule(doc: IAgentAvailability & { name?: string; email?: string }): StoredRule {
  return {
    agent_id: doc.agent_id,
    subjectType: doc.subjectType,
    ...(doc.subjectId ? { subjectId: doc.subjectId } : {}),
    mode: doc.mode,
    ...(doc.timezone ? { timezone: doc.timezone } : {}),
    ...(doc.windows?.length ? { windows: doc.windows } : {}),
    ...(doc.name ? { name: doc.name } : {}),
    ...(doc.email ? { email: doc.email } : {}),
  };
}

type AgentAvailabilityMethods = {
  listAgentAvailability: (input: { agentIds: string[] }) => Promise<StoredRule[]>;
  replaceAgentAvailability: (input: {
    agentId: string;
    tenantId?: string;
    updatedBy: string;
    rules: StoredRule[];
  }) => Promise<StoredRule[]>;
  deleteAgentAvailability: (input: { agentId: string }) => Promise<void>;
  copyAgentAvailability: (input: {
    fromAgentId: string;
    toAgentId: string;
    updatedBy: string;
  }) => Promise<void>;
};

export function createAgentAvailabilityMethods(
  mongoose: typeof import('mongoose'),
): AgentAvailabilityMethods {
  const AgentAvailability = createAgentAvailabilityModel(mongoose);

  async function listAgentAvailability({ agentIds }: { agentIds: string[] }): Promise<StoredRule[]> {
    if (!agentIds.length) {
      return [];
    }
    const docs = await AgentAvailability.find({ agent_id: { $in: agentIds } }).lean();
    return docs.map((doc) => toRule(doc));
  }

  async function replaceAgentAvailability({
    agentId,
    tenantId,
    updatedBy,
    rules,
  }: {
    agentId: string;
    tenantId?: string;
    updatedBy: string;
    rules: StoredRule[];
  }): Promise<StoredRule[]> {
    await AgentAvailability.deleteMany({ agent_id: agentId });
    if (!rules.length) {
      return [];
    }
    await AgentAvailability.insertMany(
      rules.map((rule) => ({
        agent_id: agentId,
        ...(tenantId ? { tenantId } : {}),
        subjectType: rule.subjectType,
        ...(rule.subjectId ? { subjectId: rule.subjectId } : {}),
        mode: rule.mode,
        ...(rule.timezone ? { timezone: rule.timezone } : {}),
        ...(rule.windows?.length ? { windows: rule.windows } : {}),
        updatedBy,
      })),
    );
    return listAgentAvailability({ agentIds: [agentId] });
  }

  async function deleteAgentAvailability({ agentId }: { agentId: string }): Promise<void> {
    await AgentAvailability.deleteMany({ agent_id: agentId });
  }

  async function copyAgentAvailability({
    fromAgentId,
    toAgentId,
    updatedBy,
  }: {
    fromAgentId: string;
    toAgentId: string;
    updatedBy: string;
  }): Promise<void> {
    const docs = await AgentAvailability.find({ agent_id: fromAgentId }).lean();
    if (!docs.length) {
      return;
    }
    await AgentAvailability.deleteMany({ agent_id: toAgentId });
    await AgentAvailability.insertMany(
      docs.map((doc) => ({
        agent_id: toAgentId,
        ...(doc.tenantId ? { tenantId: doc.tenantId } : {}),
        subjectType: doc.subjectType,
        ...(doc.subjectId ? { subjectId: doc.subjectId } : {}),
        mode: doc.mode,
        ...(doc.timezone ? { timezone: doc.timezone } : {}),
        ...(doc.windows?.length ? { windows: doc.windows } : {}),
        updatedBy,
      })),
    );
  }

  return {
    listAgentAvailability,
    replaceAgentAvailability,
    deleteAgentAvailability,
    copyAgentAvailability,
  };
}
