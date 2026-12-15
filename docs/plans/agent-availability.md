# Agent availability windows

Status: proposal. Groups and a personal rule that replaces them shipped after this document. Current behavior, including that overlap, is in [Agent availability](../agent-availability.md).

## Summary

A parent who is an administrator can decide when each agent may be used. A homework agent can stay available all week. A fun agent can be limited to chosen hours on chosen days. Outside those hours the fun agent is not offered, and a child can have no agent available at all.

Parents set this in the LibreChat agent editor while signed in as an administrator. It does not use the separate admin panel, and it does not require editing `librechat.yaml` or environment variables.

Family profiles from the login picker are ordinary user accounts. The parent account is the one with the admin role. Each child profile is a normal user. Availability is stored per agent, with an optional different rule for a specific user.

LibreChat already has **Schedules**, which start an agent on a timer. This feature is separate. It limits when a person may use an agent. It does not create or run jobs.

## What a parent can configure

On each saved agent, an administrator sets one default rule and any number of per-user rules.

The default rule applies to every non-admin user who can already see the agent. A per-user rule replaces the default for that one user. It does not combine with it. Giving one child later hours does not change anyone else's hours.

Each rule is one of:

- **Always.** The agent can be used at any time. This is the behavior of every agent that has no rule yet.
- **Weekly windows.** One timezone plus one or more ranges. Each range is a set of weekdays and a start and end time in that timezone. Example: Monday–Friday, 15:00–17:30, and Saturday–Sunday, 10:00–12:00, in `America/New_York`.
- **Never.** That audience cannot use the agent. Use this to turn an agent off for one child while leaving it on for everyone else, or to turn it off for everyone.

Windows repeat every week. The end time must be later than the start time on the same day. Overnight ranges are out of scope for this version. A parent who wants evening through morning adds two windows, one ending at 23:59 and one starting at 00:00 the next day.

The timezone is stored on the rule. The server evaluates it from its own clock. A child's device clock or timezone cannot extend the window. When an administrator first turns on weekly windows, the editor offers their browser timezone as the starting value, and they can change it before saving.

Administrators are not limited by these rules. They can open, edit, and chat with an agent at any time so they can test it and change the hours.

## What a family member sees

A non-admin user only sees agents they are allowed to use **and** that are open for them right now.

- The model selector and the @mention list omit closed agents.
- A model spec whose preset names a closed agent is omitted from the selector as well. The spec stays in configuration; it is only hidden while the agent is closed.
- If nothing is open, the selector shows a short message instead of an empty menu. When some agent will open later, the message includes that time in the rule's timezone, for example "Nothing is available right now. Fun Agent opens Friday at 3:00 PM." If nothing will ever open, the message does not invent a time.
- An existing conversation with a closed agent stays readable. Sending a new message is refused, with the same kind of explanation.
- A turn that already started is allowed to finish.

The browser list refreshes on focus and about every few seconds, which is the current agent-list cache. The list response also includes the next time any of this user's rules changes, and the client refetches then if the tab is still open, so an agent appears when its window starts without a reload.

## What stays the same

- Sharing is unchanged. A user who does not have view access to an agent still cannot see it, inside or outside a window. Availability is a second gate after access.
- Agents with no availability document stay available all the time.
- Ephemeral agents have no windows.
- The admin role permissions dialog (who may use or create agents at all) is unchanged.
- The separate admin panel is unchanged.
- Agent version history does not store or restore these hours. Reverting a prompt does not revert a schedule, and saving hours does not create an agent version.

## Storage

New MongoDB collection, registered with the other schemas in `@librechat/data-schemas`. One document per rule:

| Field | Meaning |
| --- | --- |
| `agent_id` | The agent's string id (`agent_…`), the same id chat requests use. |
| `tenantId` | Copied from the agent. A rule is only applied inside that tenant. |
| `subjectType` | `everyone` or `user`. |
| `subjectId` | Absent for `everyone`. The user id for a user rule. |
| `mode` | `always`, `windows`, or `never`. |
| `timezone` | IANA name. Required when `mode` is `windows`. |
| `windows` | `{ days: number[], start: string, end: string }[]`. Days are 1–7, Monday = 1, Sunday = 7. Times are `HH:mm` in the stored timezone. Start is inclusive, end is exclusive. |
| `updatedBy` | Admin user id. |

Unique index on `agent_id`, `tenantId`, `subjectType`, and `subjectId`. At most 14 windows per rule. Timezone must be one returned by `Intl.supportedValuesOf('timeZone')`. Reject a window whose end is not after its start, a duplicate weekday inside one window, and an unknown user id.

Deleting an agent deletes its rules. Duplicating an agent copies its rules onto the new agent id.

The window check is a pure function in `librechat-data-provider`, with unit tests around timezone offsets, DST transitions, an instant exactly at the start, and an instant exactly at the end. Both the API and any client preview call that function. The client preview is for the editor only. The API is what allows or refuses a chat.

Resolution for a non-admin user:

1. If a `user` rule exists for this agent and this user, use it.
2. Otherwise use the `everyone` rule.
3. If neither exists, the agent is available.
4. `always` is available. `never` is not. `windows` is available when the current instant falls inside at least one window.

## API

All of these require a signed-in administrator. Edit access to the agent is not enough. A child who can open the builder still cannot read or write hours.

- `GET /api/agents/:id/availability` returns the default rule, the user rules (with the user's display name and email), and `openNow` plus `nextChangeAt` evaluated for the administrator as a preview of the default rule.
- `PUT /api/agents/:id/availability` replaces the whole set of rules for that agent in one save, so the editor cannot leave a half-written mix. Body is validated with Zod. Unknown agent returns 404. A user id that is not in the same tenant returns 400.

`GET /api/agents` (`getListAgents` in `api/server/controllers/agents/v1.js`) keeps its access-control query. After that query, for a non-admin caller, drop agents that are closed. Add `nextChangeAt` on the response: the soonest future instant at which this caller's open/closed set would change, or null. Administrators receive the full list, each agent annotated with `availability: { mode, openNow }` so the editor can show status without a second round trip when the list is already loaded.

Do not cache the filtered list across users or across time. The handler already computes access per request. Availability is computed in that same request.

## Enforcement

The list filter is the interface. The chat path is the control. A request that names a closed agent is refused even if the client still has the agent id.

Add one check, used everywhere a non-admin user's turn resolves an agent id:

- `api/server/routes/agents/chat.js`, immediately after `canAccessAgentFromBody`. This covers normal chat.
- The added-conversation agent, in the same place `checkAddedConvoAccess` already resolves `addedConvo.agent_id`.
- Subagent calls made during that user's turn. The user on the request is the person who is limited, including when a homework agent tries to call the fun agent.
- Schedules and channel runs (Discord and the other channel ingress) when the actor is not an administrator. An automation must not be a way around the hours. Runs whose actor is an administrator still run.

Refusal is HTTP 403 with a stable error code the client already knows how to show as a toast, plus the next opening time when there is one. Opening a conversation, loading its messages, and finishing an in-flight generation are not refused.

`@mention` options come from `useListAgentsQuery`, so the filtered list is enough there. The model selector (`client/src/components/Chat/Menus/Endpoints/ModelSelector.tsx` and `ModelSelectorContext.tsx`) drops a model spec whose preset `agent_id` is missing from that filtered map.

## Editor

New section in the agent builder, rendered from `AgentPanel` only when `user.role === SystemRoles.ADMIN` and the agent has already been saved. Place it with the other sections in `AgentConfig`, after the profile fields and before tools.

The section contains:

- A status line: available now, or closed until the next window.
- The default rule: always, weekly windows, or never.
- For weekly windows: a timezone select and a row per window. Each row has weekday toggles, start, end, and remove. An add button appends a row.
- User exceptions: search with the existing people picker, then the same three modes for that user. Each exception is labeled with the person's name. Removing an exception returns that person to the default rule.
- Save writes the whole set through the PUT endpoint. It does not ride along on the agent create/update form, so changing hours does not rewrite the agent document or its versions.

Strings go in `client/src/locales/en/translation.json` only. The existing Locize workflow copies them to other languages.

## Client empty state

When the filtered agent list is empty and the user is on the agents endpoint, the selector shows the localized empty message described above, using `nextChangeAt` and the name of the agent that opens then. The server includes that name only for an agent the user is allowed to view. Sending stays disabled while the selection is empty.

## Implementation order

1. Pure window matcher and its tests in `packages/data-provider`.
2. Schema, indexes, and data methods in `packages/data-schemas`, including delete-with-agent and copy-on-duplicate.
3. Admin GET and PUT routes, Zod validation, and route tests.
4. List filtering, `nextChangeAt`, and the chat/subagent/schedule/channel checks, with tests that a non-admin is refused outside a window and an admin is not.
5. Builder section, visible only to administrators.
6. Selector and mention behavior, including the empty state and model specs that point at an agent.
7. Run the data-provider, data-schemas, and API tests that cover the new code, then exercise the builder and the selector in the browser: save a window, confirm a non-admin account loses the agent outside it, confirm send is rejected, and confirm the admin still sees the agent.

## Out of scope

- One-off dates, holidays, or a calendar exception.
- Windows that cross midnight in a single row.
- Rules aimed at a group or a role. User exceptions cover the family accounts.
- Limits on message count, token spend, or which tools an agent has. Those stay as they are.
- Any screen in the separate admin panel.
- Changing who may create, share, or edit agents.
