import {
  applyAvailability,
  availabilityDecision,
  availabilityFailureCode,
  describeAvailability,
  omitClosedModelSpecs,
  replaceAgentAvailabilitySchema,
} from './availability';
import { SystemRoles } from './roles';

const funWeekdays = {
  agent_id: 'agent_fun',
  subjectType: 'everyone' as const,
  mode: 'windows' as const,
  timezone: 'America/New_York',
  windows: [{ days: [1, 2, 3, 4, 5], start: '15:00', end: '17:30' }],
};

const child = 'child-user';

function decision(
  at: string,
  rules: typeof funWeekdays[] = [funWeekdays],
  role: SystemRoles = SystemRoles.USER,
  agentId = 'agent_fun',
  extras: { inFlight?: boolean; groupIds?: string[] } = {},
) {
  return availabilityDecision({
    agentId,
    rules,
    userId: child,
    role,
    at: new Date(at),
    groupIds: extras.groupIds,
    inFlight: extras.inFlight,
  });
}

describe('agent availability windows', () => {
  it('treats the start minute as open and the end minute as closed', () => {
    expect(decision('2026-01-05T19:59:00.000Z')).toEqual({
      allowed: false,
      code: 'agent_unavailable',
      nextOpenAt: '2026-01-05T20:00:00.000Z',
    });
    expect(decision('2026-01-05T20:00:00.000Z')).toEqual({ allowed: true });
    expect(decision('2026-01-05T22:29:00.000Z')).toEqual({ allowed: true });
    expect(decision('2026-01-05T22:30:00.000Z')).toEqual({
      allowed: false,
      code: 'agent_unavailable',
      nextOpenAt: '2026-01-06T20:00:00.000Z',
    });
  });

  it('reads the weekday and clock in the rule timezone, including daylight time', () => {
    expect(decision('2026-07-06T18:59:00.000Z')).toEqual({
      allowed: false,
      code: 'agent_unavailable',
      nextOpenAt: '2026-07-06T19:00:00.000Z',
    });
    expect(decision('2026-07-06T19:00:00.000Z')).toEqual({ allowed: true });
    expect(decision('2026-01-05T19:30:00.000Z').allowed).toBe(false);
    expect(decision('2026-07-06T19:30:00.000Z').allowed).toBe(true);
  });

  it('uses Monday as day 1 and Sunday as day 7', () => {
    const weekend = {
      ...funWeekdays,
      windows: [{ days: [7], start: '10:00', end: '12:00' }],
    };
    expect(decision('2026-01-04T14:59:00.000Z', [weekend]).allowed).toBe(false);
    expect(decision('2026-01-04T15:00:00.000Z', [weekend])).toEqual({ allowed: true });
    expect(decision('2026-01-04T17:00:00.000Z', [weekend]).allowed).toBe(false);
    expect(decision('2026-01-05T15:30:00.000Z', [weekend]).allowed).toBe(false);
  });

  it('stays correct across the spring-forward and fall-back transitions', () => {
    const overnightEdge = {
      ...funWeekdays,
      windows: [{ days: [7], start: '01:00', end: '04:00' }],
    };
    expect(decision('2026-03-08T05:59:00.000Z', [overnightEdge]).allowed).toBe(false);
    expect(decision('2026-03-08T06:00:00.000Z', [overnightEdge])).toEqual({ allowed: true });
    expect(decision('2026-03-08T07:00:00.000Z', [overnightEdge])).toEqual({ allowed: true });
    expect(decision('2026-03-08T08:00:00.000Z', [overnightEdge]).allowed).toBe(false);

    const repeatedHour = {
      ...funWeekdays,
      windows: [{ days: [7], start: '01:00', end: '02:00' }],
    };
    expect(decision('2026-11-01T05:30:00.000Z', [repeatedHour])).toEqual({ allowed: true });
    expect(decision('2026-11-01T06:30:00.000Z', [repeatedHour])).toEqual({ allowed: true });
    expect(decision('2026-11-01T07:00:00.000Z', [repeatedHour]).allowed).toBe(false);
  });

  it('keeps an agent with no rule available, and honors always and never', () => {
    expect(decision('2026-01-05T15:00:00.000Z', [], SystemRoles.USER, 'agent_homework')).toEqual({
      allowed: true,
    });
    expect(
      decision('2026-01-05T15:00:00.000Z', [
        { ...funWeekdays, mode: 'always', timezone: undefined, windows: undefined },
      ]).allowed,
    ).toBe(true);
    expect(
      decision('2026-01-05T20:00:00.000Z', [{ ...funWeekdays, mode: 'never' }]),
    ).toEqual({
      allowed: false,
      code: 'agent_unavailable',
      nextOpenAt: null,
    });
  });

  it('lets a user rule replace the default instead of combining with it', () => {
    const everyoneClosed = { ...funWeekdays, mode: 'never' as const };
    const thisChildAlways = {
      agent_id: 'agent_fun',
      subjectType: 'user' as const,
      subjectId: child,
      mode: 'always' as const,
    };
    const otherChild = {
      ...thisChildAlways,
      subjectId: 'someone-else',
    };
    expect(decision('2026-01-05T15:00:00.000Z', [everyoneClosed, thisChildAlways])).toEqual({
      allowed: true,
    });
    expect(decision('2026-01-05T20:00:00.000Z', [funWeekdays, { ...thisChildAlways, mode: 'never' }])).toEqual({
      allowed: false,
      code: 'agent_unavailable',
      nextOpenAt: null,
    });
    expect(decision('2026-01-05T20:00:00.000Z', [everyoneClosed, otherChild])).toEqual({
      allowed: false,
      code: 'agent_unavailable',
      nextOpenAt: null,
    });
  });

  it('does not limit administrators, ephemeral agents, or a turn already underway', () => {
    expect(decision('2026-01-05T15:00:00.000Z', [funWeekdays], SystemRoles.ADMIN)).toEqual({
      allowed: true,
    });
    expect(decision('2026-01-05T15:00:00.000Z', [funWeekdays], SystemRoles.USER, 'ephemeral')).toEqual({
      allowed: true,
    });
    expect(decision('2026-01-05T15:00:00.000Z', [funWeekdays], SystemRoles.USER, 'agent_fun', { inFlight: true })).toEqual({
      allowed: true,
    });
  });
});

describe('applyAvailability', () => {
  const homework = { id: 'agent_homework', name: 'Homework' };
  const fun = { id: 'agent_fun', name: 'Fun Agent' };
  const fridayOnly = {
    ...funWeekdays,
    windows: [{ days: [5], start: '15:00', end: '17:00' }],
  };

  it('hides closed agents from a non-admin and names the next opening', () => {
    const result = applyAvailability({
      agents: [homework, fun],
      rules: [fridayOnly],
      userId: child,
      role: SystemRoles.USER,
      at: new Date('2026-01-05T15:00:00.000Z'),
    });
    expect(result.agents).toEqual([homework]);
    expect(result.nextChangeAt).toBe('2026-01-09T20:00:00.000Z');
    expect(result.nextOpen).toEqual({
      id: 'agent_fun',
      name: 'Fun Agent',
      timeZone: 'America/New_York',
      at: '2026-01-09T20:00:00.000Z',
    });
  });

  it('reports the next close while an agent is inside a window', () => {
    const result = applyAvailability({
      agents: [homework, fun],
      rules: [fridayOnly],
      userId: child,
      role: SystemRoles.USER,
      at: new Date('2026-01-09T21:00:00.000Z'),
    });
    expect(result.agents.map((agent) => agent.id)).toEqual(['agent_homework', 'agent_fun']);
    expect(result.nextChangeAt).toBe('2026-01-09T22:00:00.000Z');
    expect(result.nextOpen).toBeNull();
  });

  it('leaves the list empty and invents no opening when nothing will open', () => {
    const result = applyAvailability({
      agents: [fun],
      rules: [{ ...funWeekdays, mode: 'never' }],
      userId: child,
      role: SystemRoles.USER,
      at: new Date('2026-01-05T15:00:00.000Z'),
    });
    expect(result.agents).toEqual([]);
    expect(result.nextChangeAt).toBeNull();
    expect(result.nextOpen).toBeNull();
  });

  it('shows every agent to an administrator and marks the default rule', () => {
    const result = applyAvailability({
      agents: [homework, fun],
      rules: [fridayOnly],
      userId: 'parent',
      role: SystemRoles.ADMIN,
      at: new Date('2026-01-05T15:00:00.000Z'),
    });
    expect(result.agents).toEqual([
      homework,
      { ...fun, availability: { mode: 'windows', openNow: false } },
    ]);
    expect(result.nextChangeAt).toBeNull();
    expect(result.nextOpen).toBeNull();
  });

  it('uses the user rule when choosing which closed agent opens next', () => {
    const earlier = {
      agent_id: 'agent_early',
      subjectType: 'everyone' as const,
      mode: 'windows' as const,
      timezone: 'America/New_York',
      windows: [{ days: [3], start: '10:00', end: '11:00' }],
    };
    const result = applyAvailability({
      agents: [
        { id: 'agent_fun', name: 'Fun Agent' },
        { id: 'agent_early', name: 'Early' },
      ],
      rules: [
        fridayOnly,
        earlier,
        {
          agent_id: 'agent_early',
          subjectType: 'user',
          subjectId: child,
          mode: 'never',
        },
      ],
      userId: child,
      role: SystemRoles.USER,
      at: new Date('2026-01-05T15:00:00.000Z'),
    });
    expect(result.agents).toEqual([]);
    expect(result.nextOpen).toEqual({
      id: 'agent_fun',
      name: 'Fun Agent',
      timeZone: 'America/New_York',
      at: '2026-01-09T20:00:00.000Z',
    });
  });
});

describe('omitClosedModelSpecs', () => {
  it('drops specs that point at an agent outside the open set and keeps the rest', () => {
    const specs = [
      { name: 'homework', preset: { agent_id: 'agent_homework' } },
      { name: 'fun', preset: { agent_id: 'agent_fun' } },
      { name: 'plain', preset: { endpoint: 'openAI' } },
      { name: 'blank', preset: { agent_id: '' } },
    ];
    expect(omitClosedModelSpecs(specs, new Set(['agent_homework']))).toEqual([
      specs[0],
      specs[2],
      specs[3],
    ]);
  });
});

describe('replaceAgentAvailabilitySchema', () => {
  const windowRow = { days: [1, 2, 3, 4, 5], start: '15:00', end: '17:30' };

  it('accepts a default weekly rule and a per-user replacement', () => {
    const payload = {
      rules: [
        {
          subjectType: 'everyone',
          mode: 'windows',
          timezone: 'America/New_York',
          windows: [windowRow, { days: [6, 7], start: '10:00', end: '12:00' }],
        },
        { subjectType: 'user', subjectId: child, mode: 'never' },
        { subjectType: 'user', subjectId: 'other-child', mode: 'always' },
      ],
    };
    expect(replaceAgentAvailabilitySchema.parse(payload)).toEqual(payload);
  });

  it('accepts fourteen windows and rejects a fifteenth', () => {
    const windows = Array.from({ length: 14 }, (_, index) => ({
      days: [(index % 7) + 1],
      start: '09:00',
      end: '10:00',
    }));
    const rule = {
      subjectType: 'everyone' as const,
      mode: 'windows' as const,
      timezone: 'America/New_York',
      windows,
    };
    expect(replaceAgentAvailabilitySchema.safeParse({ rules: [rule] }).success).toBe(true);
    expect(
      replaceAgentAvailabilitySchema.safeParse({
        rules: [{ ...rule, windows: [...windows, { days: [1], start: '11:00', end: '12:00' }] }],
      }).success,
    ).toBe(false);
  });

  it('rejects overnight ranges, duplicate weekdays, bad clocks, and unknown timezones', () => {
    const rule = {
      subjectType: 'everyone',
      mode: 'windows',
      timezone: 'America/New_York',
      windows: [windowRow],
    };
    expect(
      replaceAgentAvailabilitySchema.safeParse({
        rules: [{ ...rule, windows: [{ days: [1], start: '21:00', end: '07:00' }] }],
      }).success,
    ).toBe(false);
    expect(
      replaceAgentAvailabilitySchema.safeParse({
        rules: [{ ...rule, windows: [{ days: [1], start: '15:00', end: '15:00' }] }],
      }).success,
    ).toBe(false);
    expect(
      replaceAgentAvailabilitySchema.safeParse({
        rules: [{ ...rule, windows: [{ days: [1, 1], start: '15:00', end: '16:00' }] }],
      }).success,
    ).toBe(false);
    expect(
      replaceAgentAvailabilitySchema.safeParse({
        rules: [{ ...rule, windows: [{ days: [0], start: '15:00', end: '16:00' }] }],
      }).success,
    ).toBe(false);
    expect(
      replaceAgentAvailabilitySchema.safeParse({
        rules: [{ ...rule, windows: [{ days: [1], start: '15:60', end: '16:00' }] }],
      }).success,
    ).toBe(false);
    expect(
      replaceAgentAvailabilitySchema.safeParse({
        rules: [{ ...rule, timezone: 'Not/AZone' }],
      }).success,
    ).toBe(false);
    expect(
      replaceAgentAvailabilitySchema.safeParse({
        rules: [{ ...rule, timezone: undefined }],
      }).success,
    ).toBe(false);
    expect(
      replaceAgentAvailabilitySchema.safeParse({
        rules: [{ ...rule, windows: [] }],
      }).success,
    ).toBe(false);
  });

  it('rejects a second default, a repeated user, and a subject that does not match its id', () => {
    expect(
      replaceAgentAvailabilitySchema.safeParse({
        rules: [
          { subjectType: 'everyone', mode: 'always' },
          { subjectType: 'everyone', mode: 'never' },
        ],
      }).success,
    ).toBe(false);
    expect(
      replaceAgentAvailabilitySchema.safeParse({
        rules: [
          { subjectType: 'user', subjectId: child, mode: 'always' },
          { subjectType: 'user', subjectId: child, mode: 'never' },
        ],
      }).success,
    ).toBe(false);
    expect(
      replaceAgentAvailabilitySchema.safeParse({
        rules: [{ subjectType: 'user', mode: 'never' }],
      }).success,
    ).toBe(false);
    expect(
      replaceAgentAvailabilitySchema.safeParse({
        rules: [{ subjectType: 'everyone', subjectId: child, mode: 'always' }],
      }).success,
    ).toBe(false);
    expect(
      replaceAgentAvailabilitySchema.safeParse({
        rules: [{ subjectType: 'always', mode: 'always' }],
      }).success,
    ).toBe(false);
    expect(
      replaceAgentAvailabilitySchema.safeParse({
        rules: [
          {
            subjectType: 'everyone',
            mode: 'always',
            windows: [{ days: [1], start: '15:00', end: '16:00' }],
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      replaceAgentAvailabilitySchema.safeParse({
        rules: [{ subjectType: 'group', mode: 'never' }],
      }).success,
    ).toBe(false);
    expect(
      replaceAgentAvailabilitySchema.safeParse({
        rules: [
          { subjectType: 'group', subjectId: 'kids', mode: 'always' },
          { subjectType: 'group', subjectId: 'kids', mode: 'never' },
        ],
      }).success,
    ).toBe(false);
  });

  it('names the same failure the API returns for impossible or inconsistent hours', () => {
    const rule = {
      subjectType: 'everyone',
      mode: 'windows',
      timezone: 'America/New_York',
      windows: [windowRow],
    };
    const rejected = (windows: typeof windowRow[]) =>
      replaceAgentAvailabilitySchema.safeParse({ rules: [{ ...rule, windows }] });
    const overnight = rejected([{ days: [1], start: '21:00', end: '07:00' }]);
    const emptyDays = rejected([{ days: [], start: '15:00', end: '16:00' }]);
    const repeatedDay = rejected([{ days: [1, 1], start: '15:00', end: '16:00' }]);
    const badClock = rejected([{ days: [1], start: '15:60', end: '16:00' }]);
    const unknownZone = replaceAgentAvailabilitySchema.safeParse({
      rules: [{ ...rule, timezone: 'Not/AZone' }],
    });
    expect(overnight.success).toBe(false);
    expect(emptyDays.success).toBe(false);
    expect(repeatedDay.success).toBe(false);
    expect(badClock.success).toBe(false);
    expect(unknownZone.success).toBe(false);
    if (
      overnight.success ||
      emptyDays.success ||
      repeatedDay.success ||
      badClock.success ||
      unknownZone.success
    ) {
      return;
    }
    expect(availabilityFailureCode(overnight.error)).toBe('availability_end');
    expect(availabilityFailureCode(emptyDays.error)).toBe('availability_days');
    expect(availabilityFailureCode(repeatedDay.error)).toBe('availability_weekday');
    expect(availabilityFailureCode(badClock.error)).toBe('availability_clock');
    expect(availabilityFailureCode(unknownZone.error)).toBe('availability_timezone');
    expect(availabilityFailureCode({ issues: [{ message: 'Invalid input' }] })).toBe(
      'availability_invalid',
    );
  });

  it('accepts one group rule and a different rule for each child, even when an id is reused', () => {
    const payload = {
      rules: [
        { subjectType: 'group', subjectId: 'kids', mode: 'never' },
        { subjectType: 'user', subjectId: 'kids', mode: 'always' },
        { subjectType: 'user', subjectId: child, mode: 'windows', timezone: 'America/New_York', windows: [windowRow] },
      ],
    };
    expect(replaceAgentAvailabilitySchema.parse(payload)).toEqual(payload);
  });
});

describe('family group and personal schedules', () => {
  const kids = 'group-kids';
  const teens = 'group-teens';
  const ava = 'child-ava';
  const ben = 'child-ben';
  const cam = 'child-cam';
  const dee = 'child-dee';
  const evan = 'child-evan';
  const mondayHalf = new Date('2026-01-05T20:30:00.000Z');
  const mondayOverlap = new Date('2026-01-05T21:30:00.000Z');
  const agents = [
    { id: 'agent_homework', name: 'Homework' },
    { id: 'agent_fun', name: 'Fun Agent' },
  ];
  const rules = [
    {
      agent_id: 'agent_fun',
      subjectType: 'everyone' as const,
      mode: 'windows' as const,
      timezone: 'America/New_York',
      windows: [{ days: [6, 7], start: '10:00', end: '12:00' }],
    },
    {
      agent_id: 'agent_fun',
      subjectType: 'group' as const,
      subjectId: kids,
      mode: 'windows' as const,
      timezone: 'America/New_York',
      windows: [{ days: [1, 2, 3, 4, 5], start: '15:00', end: '17:00' }],
    },
    {
      agent_id: 'agent_fun',
      subjectType: 'group' as const,
      subjectId: teens,
      mode: 'windows' as const,
      timezone: 'America/New_York',
      windows: [{ days: [1, 2, 3, 4, 5], start: '16:00', end: '18:00' }],
    },
    {
      agent_id: 'agent_fun',
      subjectType: 'user' as const,
      subjectId: ava,
      mode: 'always' as const,
    },
    {
      agent_id: 'agent_fun',
      subjectType: 'user' as const,
      subjectId: ben,
      mode: 'never' as const,
    },
  ];

  function view(userId: string, groupIds: string[], at: Date) {
    const listed = applyAvailability({
      agents,
      rules,
      userId,
      groupIds,
      role: SystemRoles.USER,
      at,
    });
    const chat = availabilityDecision({
      agentId: 'agent_fun',
      rules,
      userId,
      groupIds,
      role: SystemRoles.USER,
      at,
    });
    return { listed, chat };
  }

  it('shows each saved rule as open or closed with the same check the chat uses for that rule', () => {
    const screen = describeAvailability(rules, mondayOverlap);
    expect(screen.map((rule) => [rule.subjectType, rule.subjectId ?? 'everyone', rule.openNow])).toEqual([
      ['everyone', 'everyone', false],
      ['group', kids, true],
      ['group', teens, true],
      ['user', ava, true],
      ['user', ben, false],
    ]);
    expect(view(ava, [kids], mondayOverlap).chat).toEqual({ allowed: true });
    expect(view(ben, [kids], mondayOverlap).chat).toEqual({
      allowed: false,
      code: 'agent_unavailable',
      nextOpenAt: null,
    });
  });

  it('lets one child keep a personal rule while another child in the same group keeps the group hours', () => {
    const avaView = view(ava, [kids], mondayHalf);
    const benView = view(ben, [kids], mondayHalf);
    const camView = view(cam, [kids], mondayHalf);
    expect(avaView.listed.agents.map((agent) => agent.id)).toEqual(['agent_homework', 'agent_fun']);
    expect(avaView.chat).toEqual({ allowed: true });
    expect(benView.listed.agents.map((agent) => agent.id)).toEqual(['agent_homework']);
    expect(benView.chat).toEqual({ allowed: false, code: 'agent_unavailable', nextOpenAt: null });
    expect(camView.listed.agents.map((agent) => agent.id)).toEqual(['agent_homework', 'agent_fun']);
    expect(camView.chat).toEqual({ allowed: true });
    expect(camView.listed.nextOpen).toBeNull();
  });

  it('uses the group instead of the default for members and leaves non-members on the default', () => {
    const member = view(cam, [kids], mondayOverlap);
    const outsider = view(evan, [], mondayOverlap);
    expect(member.chat).toEqual({ allowed: true });
    expect(member.listed.agents.map((agent) => agent.id)).toContain('agent_fun');
    expect(outsider.chat).toEqual({
      allowed: false,
      code: 'agent_unavailable',
      nextOpenAt: '2026-01-10T15:00:00.000Z',
    });
    expect(outsider.listed.agents.map((agent) => agent.id)).toEqual(['agent_homework']);
    expect(outsider.listed.nextOpen).toEqual({
      id: 'agent_fun',
      name: 'Fun Agent',
      timeZone: 'America/New_York',
      at: '2026-01-10T15:00:00.000Z',
    });
  });

  it('requires every matching group to be open and names the same next opening in the list and the refusal', () => {
    const beforeOverlap = view(dee, [kids, teens], mondayHalf);
    expect(beforeOverlap.chat).toEqual({
      allowed: false,
      code: 'agent_unavailable',
      nextOpenAt: '2026-01-05T21:00:00.000Z',
    });
    expect(beforeOverlap.listed.agents.map((agent) => agent.id)).toEqual(['agent_homework']);
    expect(beforeOverlap.listed.nextOpen).toEqual({
      id: 'agent_fun',
      name: 'Fun Agent',
      timeZone: 'America/New_York',
      at: beforeOverlap.chat.allowed ? '' : beforeOverlap.chat.nextOpenAt,
    });

    const during = view(dee, [kids, teens], mondayOverlap);
    expect(during.chat).toEqual({ allowed: true });
    expect(during.listed.agents.map((agent) => agent.id)).toEqual(['agent_homework', 'agent_fun']);
    expect(during.listed.nextChangeAt).toBe('2026-01-05T22:00:00.000Z');
    expect(during.listed.nextOpen).toBeNull();

    const afterKids = view(dee, [kids, teens], new Date('2026-01-05T22:30:00.000Z'));
    expect(afterKids.chat).toEqual({
      allowed: false,
      code: 'agent_unavailable',
      nextOpenAt: '2026-01-06T21:00:00.000Z',
    });
    expect(afterKids.listed.nextOpen?.at).toBe('2026-01-06T21:00:00.000Z');
    expect(afterKids.listed.nextChangeAt).toBe('2026-01-06T21:00:00.000Z');
  });

  it('allows a child whose own rule allows the agent while their group is closed', () => {
    const beforeKids = new Date('2026-01-05T19:30:00.000Z');
    const shown = describeAvailability(rules, beforeKids);
    expect(shown.find((rule) => rule.subjectId === kids)?.openNow).toBe(false);
    expect(shown.find((rule) => rule.subjectId === ava)?.openNow).toBe(true);
    expect(shown.find((rule) => rule.subjectId === ben)?.openNow).toBe(false);

    const avaView = view(ava, [kids], beforeKids);
    const camView = view(cam, [kids], beforeKids);
    expect(avaView.chat).toEqual({ allowed: true });
    expect(avaView.listed.agents.map((agent) => agent.id)).toEqual(['agent_homework', 'agent_fun']);
    expect(avaView.listed.nextOpen).toBeNull();
    expect(camView.chat).toEqual({
      allowed: false,
      code: 'agent_unavailable',
      nextOpenAt: '2026-01-05T20:00:00.000Z',
    });
    expect(camView.listed.agents.map((agent) => agent.id)).toEqual(['agent_homework']);
    expect(camView.listed.nextOpen?.at).toBe('2026-01-05T20:00:00.000Z');
  });

  it('keeps a child out when their own rule denies the agent even though the group is open', () => {
    const benView = view(ben, [kids, teens], mondayOverlap);
    const camView = view(cam, [kids], mondayOverlap);
    expect(describeAvailability(rules, mondayOverlap).find((rule) => rule.subjectId === kids)?.openNow).toBe(
      true,
    );
    expect(benView.chat).toEqual({ allowed: false, code: 'agent_unavailable', nextOpenAt: null });
    expect(benView.listed.agents.map((agent) => agent.id)).toEqual(['agent_homework']);
    expect(camView.chat).toEqual({ allowed: true });
    expect(camView.listed.agents.map((agent) => agent.id)).toContain('agent_fun');
  });

  it('lets one personal allow replace a group set to never and every other group that child is in', () => {
    const blocked = [
      {
        agent_id: 'agent_fun',
        subjectType: 'everyone' as const,
        mode: 'never' as const,
      },
      {
        agent_id: 'agent_fun',
        subjectType: 'group' as const,
        subjectId: kids,
        mode: 'never' as const,
      },
      {
        agent_id: 'agent_fun',
        subjectType: 'group' as const,
        subjectId: teens,
        mode: 'always' as const,
      },
      {
        agent_id: 'agent_fun',
        subjectType: 'user' as const,
        subjectId: ava,
        mode: 'always' as const,
      },
    ];
    const at = new Date('2026-01-05T19:30:00.000Z');
    const shown = describeAvailability(blocked, at);
    expect(shown.map((rule) => [rule.subjectType, rule.subjectId ?? 'everyone', rule.openNow])).toEqual([
      ['everyone', 'everyone', false],
      ['group', kids, false],
      ['group', teens, true],
      ['user', ava, true],
    ]);

    function decide(userId: string, groupIds: string[]) {
      return {
        chat: availabilityDecision({
          agentId: 'agent_fun',
          rules: blocked,
          userId,
          groupIds,
          role: SystemRoles.USER,
          at,
        }),
        listed: applyAvailability({
          agents,
          rules: blocked,
          userId,
          groupIds,
          role: SystemRoles.USER,
          at,
        }).agents.map((agent) => agent.id),
      };
    }

    expect(decide(ava, [kids, teens])).toEqual({
      chat: { allowed: true },
      listed: ['agent_homework', 'agent_fun'],
    });
    expect(decide(cam, [kids])).toEqual({
      chat: { allowed: false, code: 'agent_unavailable', nextOpenAt: null },
      listed: ['agent_homework'],
    });
    expect(decide(dee, [kids, teens])).toEqual({
      chat: { allowed: false, code: 'agent_unavailable', nextOpenAt: null },
      listed: ['agent_homework'],
    });
    expect(decide(evan, [])).toEqual({
      chat: { allowed: false, code: 'agent_unavailable', nextOpenAt: null },
      listed: ['agent_homework'],
    });
  });
});
