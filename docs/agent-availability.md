# Agent availability

An administrator sets when each saved agent may be used. The section is in the LibreChat agent editor, after the agent has been saved. It is off unless `AGENT_AVAILABILITY` is exactly `true`.

Sharing still decides who can see an agent. Availability is a second gate. Administrators are not limited by it, and a turn that has already started is allowed to finish. An agent with no rules is available all the time.

## Which rule applies

For one person and one agent, in this order:

1. That person's own rule replaces every group rule and the everyone rule. It does not combine with them.
2. Otherwise every group that person belongs to, and that has a rule for this agent, applies together. The agent is open only while every one of those rules is open.
3. Otherwise the everyone rule applies.
4. If none of those exist, the agent is available.

A group that is closed does not block someone who has their own allow. A group that is open does not let someone in whose own rule is closed.

Example. The Kids group is set to never for Fun Agent. Ava is in Kids and has her own rule set to always. Ava can use Fun Agent. Cam is in Kids and has no personal rule, so Cam cannot. Dee is in Kids and Teens. Teens is set to always, but Kids is set to never, and Dee has no personal rule, so Dee cannot. The same checks decide the agent list and whether a new message is accepted.

The editor shows each saved rule as open or closed on its own. Ava's row can say open while the Kids row says closed. Chat uses Ava's rule, not the Kids rule.

The other direction is the same replacement. If Kids is open and Ben's own rule is never, Ben cannot use the agent. Cam, who only has the Kids rule, can.

## Hours

Each rule is always, weekly windows, or never. Windows use the timezone stored on that rule. The server clock is what counts. A window starts at its start time and stops at its end time on the same day. The API rejects an impossible or inconsistent set and returns a stable `availability_*` code. The editor shows that code and leaves the draft in place. Hours are stored only after the API accepts them.

The list and a refused message name the next time the rules that apply to that person will open, in the timezone of the window that opens then. A never rule does not invent a time.
