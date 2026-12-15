import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createAgentAvailabilityMethods } from './availability';

describe('agent availability storage', () => {
  let server: MongoMemoryServer;
  let methods: ReturnType<typeof createAgentAvailabilityMethods>;

  beforeAll(async () => {
    server = await MongoMemoryServer.create();
    await mongoose.connect(server.getUri());
    methods = createAgentAvailabilityMethods(mongoose);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await server.stop();
  });

  beforeEach(async () => {
    await mongoose.connection.dropDatabase();
  });

  it('keeps a group rule and a separate rule for each child across save, copy, and delete', async () => {
    const saved = [
      { agent_id: 'agent_fun', subjectType: 'everyone' as const, mode: 'never' as const },
      {
        agent_id: 'agent_fun',
        subjectType: 'group' as const,
        subjectId: 'kids',
        mode: 'windows' as const,
        timezone: 'America/New_York',
        windows: [{ days: [1, 2, 3, 4, 5], start: '15:00', end: '17:00' }],
      },
      { agent_id: 'agent_fun', subjectType: 'user' as const, subjectId: 'ava', mode: 'always' as const },
      { agent_id: 'agent_fun', subjectType: 'user' as const, subjectId: 'ben', mode: 'never' as const },
    ];

    const stored = await methods.replaceAgentAvailability({
      agentId: 'agent_fun',
      updatedBy: 'parent',
      rules: saved,
    });
    expect(stored).toEqual(expect.arrayContaining(saved));
    expect(stored).toHaveLength(saved.length);

    await methods.copyAgentAvailability({
      fromAgentId: 'agent_fun',
      toAgentId: 'agent_copy',
      updatedBy: 'parent',
    });
    const copied = await methods.listAgentAvailability({ agentIds: ['agent_copy'] });
    expect(copied.map(({ agent_id: _agentId, ...rule }) => rule)).toEqual(
      expect.arrayContaining(saved.map(({ agent_id: _agentId, ...rule }) => rule)),
    );

    await methods.deleteAgentAvailability({ agentId: 'agent_fun' });
    expect(await methods.listAgentAvailability({ agentIds: ['agent_fun'] })).toEqual([]);
    expect(copied).toHaveLength(saved.length);
    expect(await methods.listAgentAvailability({ agentIds: ['agent_copy'] })).toHaveLength(saved.length);
  });
});
