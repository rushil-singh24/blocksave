# Klaviyo setup

BlockSave runs without Klaviyo in demo mode. Follow this only to use a real account.

## 1. Create a private key
In Klaviyo, open **Settings > API keys > Create private API key**. Choose a custom key with these scopes:

| Scope | Access | Why |
|---|---|---|
| Accounts | Read | The sender address for the emails |
| Events | Full | Send our events, read engagement back |
| Flows | Full | Create the seven drafts and check them |
| Lists | Full | Create the two lists and add people to them |
| Metrics | Read | Find metric ids |
| Profiles | Full | Save a homeowner's neighborhood and services |
| Segments | Full | Create and read the two segments |
| Subscriptions | Full | Record consent and unsubscribes |
| Templates | Full | Create and update the emails |

## 2. Fill in `.env.local`
```
KLAVIYO_API_KEY=pk_...
EMAIL_ALLOWLIST=you@example.org,partner@example.org
```
Only addresses on `EMAIL_ALLOWLIST` can be subscribed or sent an event with an email address. An empty list means nobody.

## 3. Create everything
```
pnpm klaviyo:setup
pnpm db:seed
```
`klaviyo:setup` creates 9 metrics, 2 lists, 7 templates, 7 flows and 2 segments. It can be run again at any time: it adds what is missing, updates changed emails and leaves flows that are already on as they are.
`db:seed` clears the local database, sends the simulated history to Klaviyo and reads it back. Restart the app afterwards.

| Flow | Starts on | Goes to |
|---|---|---|
| Crew Nearby | A matching block opens | Subscribed people who asked for alerts. Engaged and new people first, the rest a day later if spots are left |
| Deal Joined | Someone joins | Subscribed people who ticked the booking box |
| Price Dropped | A later join lowers the price | The same |
| Deal Confirmed | The deadline passes with enough homes | The same |
| Deal Not Filled | The deadline passes without enough homes | The same |
| Closing Soon | About a day before the deadline | Subscribed people with alerts on who looked at the block and did not join |
| Job Completed | The business marks the work as done | Subscribed people who ticked the booking box, for each home served |

The app decides when a reminder is due, and Klaviyo sends it at once. A delay inside the flow would not work, because each block has its own deadline and someone may join in the meantime. A reminder that is still waiting is dropped if that person joins or the block closes. The exact times are in `src/domain/config.ts`.

Smart Sending is off for all seven. Otherwise Klaviyo could hold back a price drop because an alert went out earlier that day.

## 4. Turn the flows on
Setup leaves every flow as a draft, so **no email is sent until you do this**. For each flow named `BlockSave: ...`:

1. Open **Flows** and choose the flow.
2. Open the email and check the preview.
3. At the top right, set the flow to **Live** and confirm that the email inside is live too.

A flow does not email people for events from before it went live. New accounts can also be held for a compliance review before their first email.

## Good to know
- `BlockSave: confirm first` is a double opt-in list. Someone who had unsubscribed goes there, and Klaviyo emails them a link to confirm. The app turns their emails back on only when Klaviyo reports that they did. Do not change the list to single opt-in.
- With a key, the app reads responses and unsubscribes back every 5 minutes. **Refresh responses** does it at once.
- Simulated people have no email address in Klaviyo and are marked `is_simulated`, so no flow can email them.
- Street addresses and surnames are never sent to Klaviyo.
- Klaviyo keeps activity after a local reset. The app ignores blocks it does not know, and ignores alert fatigue that simulated people built up before the reset. For real people, the segments always count.
- Only `Crew Nearby` counts as an alert in response rates and in the alert fatigue segment. A click in a reminder counts as a response, as in any other email.
