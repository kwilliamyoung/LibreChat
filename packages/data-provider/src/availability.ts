import { z } from 'zod';
import { SystemRoles } from './roles';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const WEEKDAYS: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

export type AvailabilityMode = 'always' | 'windows' | 'never';

export type AvailabilityWindow = {
  days: number[];
  start: string;
  end: string;
};

export type AvailabilityRule = {
  agent_id: string;
  subjectType: 'everyone' | 'user';
  subjectId?: string;
  mode: AvailabilityMode;
  timezone?: string;
  windows?: AvailabilityWindow[];
};

type ZonedParts = {
  weekday: number;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatters.get(timeZone);
  if (cached) {
    return cached;
  }
  const created = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  formatters.set(timeZone, created);
  return created;
}

function zonedParts(at: Date, timeZone: string): ZonedParts {
  const bag: Record<string, string> = {};
  for (const part of formatter(timeZone).formatToParts(at)) {
    if (part.type !== 'literal') {
      bag[part.type] = part.value;
    }
  }
  let hour = Number(bag.hour);
  if (hour === 24) {
    hour = 0;
  }
  return {
    weekday: WEEKDAYS[bag.weekday] ?? 0,
    year: Number(bag.year),
    month: Number(bag.month),
    day: Number(bag.day),
    hour,
    minute: Number(bag.minute),
    second: Number(bag.second ?? 0),
  };
}

function clockMinutes(value: string): number {
  const [hour, minute] = value.split(':');
  return Number(hour) * 60 + Number(minute);
}

function shiftDate(year: number, month: number, day: number, offset: number) {
  const shifted = new Date(Date.UTC(year, month - 1, day + offset));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function isoWeekday(year: number, month: number, day: number): number {
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

function offsetMs(timeZone: string, at: Date): number {
  const parts = zonedParts(at, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - at.getTime();
}

function zonedTimeToUtc(
  timeZone: string,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): Date | null {
  const wall = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let utc = wall;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const next = wall - offsetMs(timeZone, new Date(utc));
    if (next === utc) {
      break;
    }
    utc = next;
  }
  const result = new Date(utc);
  const parts = zonedParts(result, timeZone);
  if (
    parts.year !== year ||
    parts.month !== month ||
    parts.day !== day ||
    parts.hour !== hour ||
    parts.minute !== minute
  ) {
    return null;
  }
  return result;
}

function isWindowsOpen(rule: AvailabilityRule, at: Date): boolean {
  if (!rule.timezone || !rule.windows?.length) {
    return false;
  }
  const parts = zonedParts(at, rule.timezone);
  const minute = parts.hour * 60 + parts.minute;
  return rule.windows.some(
    (window) =>
      window.days.includes(parts.weekday) &&
      minute >= clockMinutes(window.start) &&
      minute < clockMinutes(window.end),
  );
}

function isRuleOpen(rule: AvailabilityRule | null, at: Date): boolean {
  if (!rule || rule.mode === 'always') {
    return true;
  }
  if (rule.mode === 'never') {
    return false;
  }
  return isWindowsOpen(rule, at);
}

function boundaries(rule: AvailabilityRule, at: Date): Date[] {
  if (rule.mode !== 'windows' || !rule.timezone || !rule.windows?.length) {
    return [];
  }
  const local = zonedParts(at, rule.timezone);
  const points: Date[] = [];
  for (let offset = 0; offset <= 8; offset += 1) {
    const date = shiftDate(local.year, local.month, local.day, offset);
    const weekday = isoWeekday(date.year, date.month, date.day);
    for (const window of rule.windows) {
      if (!window.days.includes(weekday)) {
        continue;
      }
      const [startHour, startMinute] = window.start.split(':').map(Number);
      const [endHour, endMinute] = window.end.split(':').map(Number);
      const start = zonedTimeToUtc(
        rule.timezone,
        date.year,
        date.month,
        date.day,
        startHour,
        startMinute,
      );
      const end = zonedTimeToUtc(rule.timezone, date.year, date.month, date.day, endHour, endMinute);
      if (start && start.getTime() > at.getTime()) {
        points.push(start);
      }
      if (end && end.getTime() > at.getTime()) {
        points.push(end);
      }
    }
  }
  points.sort((left, right) => left.getTime() - right.getTime());
  return points;
}

function nextBoundary(rule: AvailabilityRule, at: Date): Date | null {
  const open = isRuleOpen(rule, at);
  for (const point of boundaries(rule, at)) {
    if (isRuleOpen(rule, point) !== open) {
      return point;
    }
  }
  return null;
}

function nextOpening(rule: AvailabilityRule, at: Date): Date | null {
  if (rule.mode !== 'windows' || isRuleOpen(rule, at)) {
    return null;
  }
  for (const point of boundaries(rule, at)) {
    if (isRuleOpen(rule, point)) {
      return point;
    }
  }
  return null;
}

function resolveRule(rules: AvailabilityRule[], userId: string): AvailabilityRule | null {
  return (
    rules.find((rule) => rule.subjectType === 'user' && rule.subjectId === userId) ??
    rules.find((rule) => rule.subjectType === 'everyone') ??
    null
  );
}

export function availabilityDecision(input: {
  agentId: string;
  rules: AvailabilityRule[];
  userId: string;
  role: SystemRoles | string;
  at: Date;
  inFlight?: boolean;
}): { allowed: true } | { allowed: false; code: 'agent_unavailable'; nextOpenAt: string | null } {
  if (
    input.inFlight === true ||
    input.role === SystemRoles.ADMIN ||
    !input.agentId.startsWith('agent_')
  ) {
    return { allowed: true };
  }
  const rule = resolveRule(
    input.rules.filter((candidate) => candidate.agent_id === input.agentId),
    input.userId,
  );
  if (isRuleOpen(rule, input.at)) {
    return { allowed: true };
  }
  const opening = rule ? nextOpening(rule, input.at) : null;
  return {
    allowed: false,
    code: 'agent_unavailable',
    nextOpenAt: opening ? opening.toISOString() : null,
  };
}

export function applyAvailability<T extends { id: string; name?: string | null }>(input: {
  agents: T[];
  rules: AvailabilityRule[];
  userId: string;
  role: SystemRoles | string;
  at: Date;
}): {
  agents: Array<T & { availability?: { mode: AvailabilityMode; openNow: boolean } }>;
  nextChangeAt: string | null;
  nextOpen: { id: string; name?: string; at: string } | null;
} {
  if (input.role === SystemRoles.ADMIN) {
    return {
      agents: input.agents.map((agent) => {
        const everyone = input.rules.find(
          (rule) => rule.agent_id === agent.id && rule.subjectType === 'everyone',
        );
        if (!everyone) {
          return agent;
        }
        return {
          ...agent,
          availability: { mode: everyone.mode, openNow: isRuleOpen(everyone, input.at) },
        };
      }),
      nextChangeAt: null,
      nextOpen: null,
    };
  }

  const visible: T[] = [];
  let nextChange: Date | null = null;
  let nextOpen: { at: Date; index: number; id: string; name?: string } | null = null;
  input.agents.forEach((agent, index) => {
    const rule = resolveRule(
      input.rules.filter((candidate) => candidate.agent_id === agent.id),
      input.userId,
    );
    const open = isRuleOpen(rule, input.at);
    if (open) {
      visible.push(agent);
    }
    if (rule?.mode === 'windows') {
      const change = nextBoundary(rule, input.at);
      if (change && (nextChange == null || change < nextChange)) {
        nextChange = change;
      }
      if (!open) {
        const opening = nextOpening(rule, input.at);
        if (
          opening &&
          (nextOpen == null ||
            opening < nextOpen.at ||
            (opening.getTime() === nextOpen.at.getTime() && index < nextOpen.index))
        ) {
          nextOpen = {
            at: opening,
            index,
            id: agent.id,
            ...(agent.name ? { name: agent.name } : {}),
          };
        }
      }
    }
  });

  return {
    agents: visible,
    nextChangeAt: nextChange ? nextChange.toISOString() : null,
    nextOpen: nextOpen
      ? { id: nextOpen.id, ...(nextOpen.name ? { name: nextOpen.name } : {}), at: nextOpen.at.toISOString() }
      : null,
  };
}

export function omitClosedModelSpecs<T extends { preset?: { agent_id?: string | null } }>(
  specs: T[],
  openAgentIds: ReadonlySet<string>,
): T[] {
  return specs.filter((spec) => {
    const agentId = spec.preset?.agent_id;
    if (!agentId) {
      return true;
    }
    return openAgentIds.has(agentId);
  });
}

const windowSchema = z
  .object({
    days: z.array(z.number().int().min(1).max(7)).min(1),
    start: z.string().regex(TIME),
    end: z.string().regex(TIME),
  })
  .superRefine((window, ctx) => {
    if (new Set(window.days).size !== window.days.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'A weekday is repeated' });
    }
    if (clockMinutes(window.end) <= clockMinutes(window.start)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'End must be after start' });
    }
  });

const ruleSchema = z
  .object({
    subjectType: z.enum(['everyone', 'user']),
    subjectId: z.string().min(1).optional(),
    mode: z.enum(['always', 'windows', 'never']),
    timezone: z.string().min(1).optional(),
    windows: z.array(windowSchema).max(14).optional(),
  })
  .superRefine((rule, ctx) => {
    if (rule.mode === 'windows') {
      if (!rule.timezone || !rule.windows?.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Weekly windows need a timezone and at least one range',
        });
      } else if (!knownTimezone(rule.timezone)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Unknown timezone' });
      }
      return;
    }
    if (rule.windows != null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Only weekly windows include ranges',
      });
    }
  });

function knownTimezone(timeZone: string): boolean {
  const supported = Intl.supportedValuesOf?.('timeZone');
  if (!supported) {
    try {
      formatter(timeZone);
      return true;
    } catch {
      return false;
    }
  }
  return supported.includes(timeZone);
}

export const replaceAgentAvailabilitySchema = z
  .object({
    rules: z.array(ruleSchema),
  })
  .superRefine((payload, ctx) => {
    let everyone = 0;
    const users = new Set<string>();
    for (const rule of payload.rules) {
      if (rule.subjectType === 'everyone') {
        everyone += 1;
        if (rule.subjectId != null) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'The default rule does not name a user',
          });
        }
        continue;
      }
      if (!rule.subjectId) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'A user rule names a user' });
        continue;
      }
      if (users.has(rule.subjectId)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'A user has two rules' });
      }
      users.add(rule.subjectId);
    }
    if (everyone > 1) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Only one default rule is allowed' });
    }
  });

export type ReplaceAgentAvailability = z.infer<typeof replaceAgentAvailabilitySchema>;
