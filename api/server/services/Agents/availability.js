const { isEnabled } = require('@librechat/api');
const {
  SystemRoles,
  applyAvailability,
  availabilityDecision,
  describeAvailability,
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

async function memberGroupIds(req) {
  const params = { userId: req.user.id, role: req.user.role };
  if (Object.prototype.hasOwnProperty.call(req.user, 'idOnTheSource')) {
    params.idOnTheSource = req.user.idOnTheSource ?? null;
  }
  const principals = await db.getUserPrincipals(params);
  return principals.flatMap((principal) =>
    principal.principalType === 'group' && principal.principalId != null
      ? [String(principal.principalId)]
      : [],
  );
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
    groupIds: await memberGroupIds(req),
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
  const groupIds = req.user.role === SystemRoles.ADMIN ? [] : await memberGroupIds(req);
  return applyAvailability({
    agents,
    rules,
    userId: String(req.user.id),
    role: req.user.role,
    groupIds,
    at: new Date(),
  });
}

async function namesForRules(rules) {
  const userIds = [
    ...new Set(
      rules.flatMap((rule) => (rule.subjectType === 'user' && rule.subjectId ? [rule.subjectId] : [])),
    ),
  ];
  const groupIds = [
    ...new Set(
      rules.flatMap((rule) =>
        rule.subjectType === 'group' && rule.subjectId ? [rule.subjectId] : [],
      ),
    ),
  ];
  const users = await Promise.all(userIds.map((id) => db.getUserById(id, ['name', 'email'])));
  const groups = await Promise.all(
    groupIds.map(async (id) => {
      if (typeof db.findGroupById !== 'function') {
        return null;
      }
      try {
        const group = await db.findGroupById(id, { name: 1, email: 1 });
        return group ? { id, name: group.name, email: group.email } : null;
      } catch {
        return null;
      }
    }),
  );
  return {
    users: new Map(
      users
        .filter(Boolean)
        .map((user) => [String(user._id), { name: user.name, email: user.email }]),
    ),
    groups: new Map(groups.filter(Boolean).map((group) => [group.id, group])),
  };
}

async function readAgentAvailability(agentId) {
  const rules = await db.listAgentAvailability({ agentIds: [agentId] });
  const names = await namesForRules(rules);
  const described = describeAvailability(rules, new Date()).map((rule) => {
    const named =
      rule.subjectType === 'group'
        ? names.groups.get(rule.subjectId)
        : names.users.get(rule.subjectId);
    return {
      ...rule,
      ...(named?.name ? { name: named.name } : {}),
      ...(named?.email ? { email: named.email } : {}),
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
    serverTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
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
