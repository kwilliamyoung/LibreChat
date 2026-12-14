const { decideAgentAvailability, refusal } = require('~/server/services/Agents/availability');

const requireAgentAvailability = async (req, res, next) => {
  try {
    const inFlight = req.path === '/resume';
    const agentIds = [req.body?.agent_id, req.body?.addedConvo?.agent_id].filter(
      (agentId) => typeof agentId === 'string' && agentId.startsWith('agent_'),
    );
    for (const agentId of agentIds) {
      const decision = await decideAgentAvailability({ req, agentId, inFlight });
      if (!decision.allowed) {
        return res.status(403).json(refusal(decision));
      }
    }
    return next();
  } catch (error) {
    return next(error);
  }
};

module.exports = requireAgentAvailability;
