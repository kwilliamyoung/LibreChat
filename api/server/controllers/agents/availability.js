const { SystemRoles, availabilityFailureCode } = require('librechat-data-provider');
const { logger } = require('@librechat/data-schemas');
const {
  agentAvailabilityEnabled,
  readAgentAvailability,
  replaceAgentAvailabilitySchema,
} = require('~/server/services/Agents/availability');
const db = require('~/models');

function requireAdmin(req, res) {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return false;
  }
  if (req.user.role !== SystemRoles.ADMIN) {
    res.status(403).json({ error: 'Forbidden' });
    return false;
  }
  return true;
}

const getAgentAvailability = async (req, res) => {
  if (!agentAvailabilityEnabled()) {
    return res.status(404).json({ error: 'Not found' });
  }
  if (!requireAdmin(req, res)) {
    return;
  }
  try {
    const agent = await db.getAgent({ id: req.params.id });
    if (!agent) {
      return res.status(404).json({ error: 'Agent not found' });
    }
    return res.json(await readAgentAvailability(req.params.id));
  } catch (error) {
    logger.error('[/Agents/:id/availability] Error reading availability', error);
    return res.status(500).json({ error: error.message });
  }
};

const putAgentAvailability = async (req, res) => {
  if (!agentAvailabilityEnabled()) {
    return res.status(404).json({ error: 'Not found' });
  }
  if (!requireAdmin(req, res)) {
    return;
  }
  const parsed = replaceAgentAvailabilitySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Invalid availability',
      code: availabilityFailureCode(parsed.error),
    });
  }
  try {
    const agent = await db.getAgent({ id: req.params.id });
    if (!agent) {
      return res.status(404).json({ error: 'Agent not found' });
    }
    for (const rule of parsed.data.rules) {
      if (!rule.subjectId) {
        continue;
      }
      if (rule.subjectType === 'group') {
        let group = null;
        try {
          group = await db.findGroupById(rule.subjectId, { tenantId: 1 });
        } catch {
          group = null;
        }
        const sameTenant =
          (agent.tenantId ?? null) === (group?.tenantId ?? null) ||
          (agent.tenantId == null && group?.tenantId == null);
        if (!group || !sameTenant) {
          return res.status(400).json({ error: 'Unknown group', code: 'availability_unknown_group' });
        }
        continue;
      }
      const user = await db.getUserById(rule.subjectId, ['email', 'tenantId']);
      const sameTenant =
        (agent.tenantId ?? null) === (user?.tenantId ?? null) ||
        (agent.tenantId == null && user?.tenantId == null);
      if (!user || !sameTenant) {
        return res.status(400).json({ error: 'Unknown user', code: 'availability_unknown_user' });
      }
    }
    await db.replaceAgentAvailability({
      agentId: agent.id,
      tenantId: agent.tenantId,
      updatedBy: String(req.user.id),
      rules: parsed.data.rules.map((rule) => ({ ...rule, agent_id: agent.id })),
    });
    return res.json(await readAgentAvailability(agent.id));
  } catch (error) {
    logger.error('[/Agents/:id/availability] Error saving availability', error);
    return res.status(500).json({ error: error.message });
  }
};

module.exports = {
  getAgentAvailability,
  putAgentAvailability,
};
