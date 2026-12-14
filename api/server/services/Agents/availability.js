const { isEnabled } = require('@librechat/api');
const {
  SystemRoles,
  applyAvailability,
  availabilityDecision,
  replaceAgentAvailabilitySchema,
} = require('librechat-data-provider');
const db = require('~/models');

/** Weekly hours are off unless `AGENT_AVAILABILITY` is exactly true. */
function agentAvailabilityEnabled(env = process.env) {
  return isEnabled(env.AGENT_AVAILABILITY);
}

function canReadAvailability(dbMethods) {
  return typeof dbMethods?.listAgentAvailability === 'function';
}

async function decideAgentAvailability({ req, agentId, inFlight = false }) {
  if (
    !agentAvailabilityEnabled() ||
    !canReadAvailability(db) ||
    !req?.user ||
    req.user.role === SystemRoles.ADMIN
  ) {
    return { allowed: true };
  }
  const rules = await db.listAgentAvailability({ agentIds: [agentId] });
  return availabilityDecision({
    agentId,
    rules,
    userId: String(req.user.id),
    role: req.user.role,
    at: new Date(),
    inFlight,
  });
}

async function presentAgentList(req, agents) {
  if (
    !agentAvailabilityEnabled() ||
    !canReadAvailability(db) ||
    !Array.isArray(agents) ||
    agents.length === 0
  ) {
    return { agents: agents ?? [], nextChangeAt: null, nextOpen: null };
  }
  const rules = await db.listAgentAvailability({
    agentIds: agents.map((agent) => agent.id).filter(Boolean),
  });
  return applyAvailability({
    agents,
    rules,
    userId: String(req.user.id),
    role: req.user.role,
    at: new Date(),
  });
}

async function usersForRules(rules) {
  const ids = [...new Set(rules.flatMap((rule) => (rule.subjectId ? [rule.subjectId] : [])))];
  const users = await Promise.all(ids.map((id) => db.getUserById(id, ['name', 'email'])));
  return new Map(
    users.filter(Boolean).map((user) => [String(user._id), { name: user.name, email: user.email }]),
  );
}

async function readAgentAvailability(agentId) {
  const rules = await db.listAgentAvailability({ agentIds: [agentId] });
  const people = await usersForRules(rules);
  const described = rules.map((rule) => {
    const person = rule.subjectId ? people.get(rule.subjectId) : undefined;
    return {
      ...rule,
      ...(person?.name ? { name: person.name } : {}),
      ...(person?.email ? { email: person.email } : {}),
    };
  });
  const preview = applyAvailability({
    agents: [{ id: agentId, name: '' }],
    rules,
    userId: '',
    role: SystemRoles.USER,
    at: new Date(),
  });
  const everyone = rules.find((rule) => rule.subjectType === 'everyone');
  return {
    rules: described.map(({ agent_id: _agentId, ...rule }) => rule),
    openNow: everyone ? preview.agents.length > 0 : true,
    nextChangeAt: everyone ? preview.nextChangeAt : null,
  };
}

function refusal(decision) {
  return {
    error: 'Forbidden',
    code: decision.code,
    nextOpenAt: decision.nextOpenAt,
    message: decision.nextOpenAt
      ? 'This agent is not available right now.'
      : 'This agent is not available.',
  };
}

module.exports = {
  agentAvailabilityEnabled,
  decideAgentAvailability,
  presentAgentList,
  readAgentAvailability,
  replaceAgentAvailabilitySchema,
  refusal,
};
