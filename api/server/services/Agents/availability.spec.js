jest.mock('~/models', () => ({}));
jest.mock('librechat-data-provider', () => ({
  SystemRoles: { ADMIN: 'ADMIN', USER: 'USER' },
}));

const { agentAvailabilityEnabled } = require('./availability');

describe('agentAvailabilityEnabled', () => {
  it('stays off unless AGENT_AVAILABILITY is exactly true', () => {
    expect(agentAvailabilityEnabled({})).toBe(false);
    expect(agentAvailabilityEnabled({ AGENT_AVAILABILITY: 'false' })).toBe(false);
    expect(agentAvailabilityEnabled({ AGENT_AVAILABILITY: 'TRUE' })).toBe(true);
  });
});
