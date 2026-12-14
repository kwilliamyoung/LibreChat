import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Input } from '@librechat/client';
import { PrincipalType, QueryKeys, SystemRoles, dataService } from 'librechat-data-provider';
import type { AvailabilityMode, AvailabilityWindow } from 'librechat-data-provider';
import type { TPrincipal } from 'librechat-data-provider';
import UnifiedPeopleSearch from '~/components/Sharing/PeoplePicker/UnifiedPeopleSearch';
import { useGetStartupConfig } from '~/data-provider';
import { useAuthContext, useLocalize } from '~/hooks';

type DraftRule = {
  subjectType: 'everyone' | 'user';
  subjectId?: string;
  mode: AvailabilityMode;
  timezone?: string;
  windows?: AvailabilityWindow[];
  name?: string;
  email?: string;
};

type AvailabilityResponse = {
  rules: DraftRule[];
  openNow: boolean;
  nextChangeAt: string | null;
};

const DAY_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

const emptyWindow = (): AvailabilityWindow => ({
  days: [1, 2, 3, 4, 5],
  start: '15:00',
  end: '17:30',
});

function browserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

function toPayload(rules: DraftRule[]) {
  return {
    rules: rules.map((rule) => ({
      subjectType: rule.subjectType,
      ...(rule.subjectId ? { subjectId: rule.subjectId } : {}),
      mode: rule.mode,
      ...(rule.mode === 'windows'
        ? {
            timezone: rule.timezone,
            windows: (rule.windows ?? []).map((window) => ({
              ...window,
              start: window.start.slice(0, 5),
              end: window.end.slice(0, 5),
            })),
          }
        : {}),
    })),
  };
}

export default function Availability({ agentId }: { agentId?: string }) {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const { data: startupConfig } = useGetStartupConfig();
  const queryClient = useQueryClient();
  const saved = typeof agentId === 'string' && agentId.startsWith('agent_');
  const enabled =
    startupConfig?.agentAvailability === true && user?.role === SystemRoles.ADMIN && saved;
  const query = useQuery(
    [QueryKeys.agents, 'availability', agentId],
    () => dataService.getAgentAvailability(agentId ?? '') as Promise<AvailabilityResponse>,
    { enabled },
  );
  const [rules, setRules] = useState<DraftRule[]>([]);
  const [openNow, setOpenNow] = useState(true);

  useEffect(() => {
    if (!query.data) {
      return;
    }
    setRules(query.data.rules);
    setOpenNow(query.data.openNow);
  }, [query.data]);

  const save = useMutation(
    () => dataService.updateAgentAvailability(agentId ?? '', toPayload(rules)),
    {
      onSuccess: (response) => {
        const next = response as AvailabilityResponse;
        setRules(next.rules);
        setOpenNow(next.openNow);
        void queryClient.invalidateQueries([QueryKeys.agents]);
      },
    },
  );

  if (!enabled) {
    return null;
  }

  const everyone = rules.find((rule) => rule.subjectType === 'everyone') ?? {
    subjectType: 'everyone' as const,
    mode: 'always' as const,
  };
  const exceptions = rules.filter((rule) => rule.subjectType === 'user');

  const writeEveryone = (next: DraftRule) => {
    setRules([next, ...exceptions]);
  };

  const writeException = (subjectId: string, next: DraftRule) => {
    setRules([
      everyone,
      ...exceptions.map((rule) => (rule.subjectId === subjectId ? next : rule)),
    ]);
  };

  return (
    <section className="border-border-medium mb-3 flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{localize('com_ui_agent_availability')}</h3>
        <span className="text-text-secondary text-xs">
          {openNow
            ? localize('com_ui_agent_availability_open')
            : localize('com_ui_agent_availability_closed')}
        </span>
      </div>
      <RuleEditor
        label={localize('com_ui_agent_availability_default')}
        rule={everyone}
        onChange={writeEveryone}
      />
      {exceptions.map((rule) => (
        <div key={rule.subjectId} className="flex flex-col gap-2">
          <RuleEditor
            label={rule.name || rule.email || rule.subjectId || ''}
            rule={rule}
            onChange={(next) => writeException(rule.subjectId ?? '', next)}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              setRules(rules.filter((candidate) => candidate.subjectId !== rule.subjectId))
            }
          >
            {localize('com_ui_delete')}
          </Button>
        </div>
      ))}
      <UnifiedPeopleSearch
        typeFilter={[PrincipalType.USER]}
        excludeIds={exceptions.map((rule) => rule.subjectId)}
        placeholder={localize('com_ui_agent_availability_exception')}
        onAddPeople={(people: TPrincipal[]) => {
          const additions = people.flatMap((person) =>
            person.id
              ? [
                  {
                    subjectType: 'user' as const,
                    subjectId: person.id,
                    mode: 'never' as const,
                    name: person.name,
                    email: person.email,
                  },
                ]
              : [],
          );
          if (additions.length) {
            setRules([everyone, ...exceptions, ...additions]);
          }
        }}
      />
      <Button type="button" size="sm" disabled={save.isLoading} onClick={() => save.mutate()}>
        {localize('com_ui_save')}
      </Button>
    </section>
  );
}

function RuleEditor({
  label,
  rule,
  onChange,
}: {
  label: string;
  rule: DraftRule;
  onChange: (rule: DraftRule) => void;
}) {
  const localize = useLocalize();
  const windows = rule.windows ?? [];
  return (
    <div className="flex flex-col gap-2">
      <span className="text-text-secondary text-xs">{label}</span>
      <select
        className="border-border-medium bg-surface-primary rounded-md border px-2 py-1 text-sm"
        value={rule.mode}
        aria-label={label}
        onChange={(event) => {
          const mode = event.target.value as AvailabilityMode;
          onChange({
            ...rule,
            mode,
            ...(mode === 'windows'
              ? {
                  timezone: rule.timezone || browserTimezone(),
                  windows: windows.length ? windows : [emptyWindow()],
                }
              : { timezone: undefined, windows: undefined }),
          });
        }}
      >
        <option value="always">{localize('com_ui_agent_availability_always')}</option>
        <option value="windows">{localize('com_ui_agent_availability_windows')}</option>
        <option value="never">{localize('com_ui_agent_availability_never')}</option>
      </select>
      {rule.mode === 'windows' && (
        <>
          <Input
            value={rule.timezone ?? ''}
            aria-label={localize('com_ui_agent_availability_timezone')}
            placeholder={localize('com_ui_agent_availability_timezone')}
            onChange={(event) => onChange({ ...rule, timezone: event.target.value })}
          />
          {windows.map((window, index) => (
            <div key={`${window.start}-${index}`} className="flex flex-wrap items-center gap-1">
              {DAY_LABELS.map((day, dayIndex) => {
                const value = dayIndex + 1;
                const selected = window.days.includes(value);
                return (
                  <button
                    key={value}
                    type="button"
                    className={
                      selected
                        ? 'bg-surface-active rounded px-1.5 py-0.5 text-xs'
                        : 'rounded px-1.5 py-0.5 text-xs opacity-60'
                    }
                    aria-pressed={selected}
                    onClick={() => {
                      const days = selected
                        ? window.days.filter((day) => day !== value)
                        : [...window.days, value].sort((left, right) => left - right);
                      const next = windows.map((candidate, candidateIndex) =>
                        candidateIndex === index ? { ...candidate, days } : candidate,
                      );
                      onChange({ ...rule, windows: next });
                    }}
                  >
                    {day}
                  </button>
                );
              })}
              <Input
                type="time"
                value={window.start}
                aria-label={window.start}
                onChange={(event) => {
                  const next = windows.map((candidate, candidateIndex) =>
                    candidateIndex === index ? { ...candidate, start: event.target.value } : candidate,
                  );
                  onChange({ ...rule, windows: next });
                }}
              />
              <Input
                type="time"
                value={window.end}
                aria-label={window.end}
                onChange={(event) => {
                  const next = windows.map((candidate, candidateIndex) =>
                    candidateIndex === index ? { ...candidate, end: event.target.value } : candidate,
                  );
                  onChange({ ...rule, windows: next });
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={localize('com_ui_agent_availability_remove_window')}
                onClick={() =>
                  onChange({
                    ...rule,
                    windows: windows.filter((_, candidateIndex) => candidateIndex !== index),
                  })
                }
              >
                {localize('com_ui_delete')}
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onChange({ ...rule, windows: [...windows, emptyWindow()] })}
          >
            {localize('com_ui_agent_availability_add_window')}
          </Button>
        </>
      )}
    </div>
  );
}
