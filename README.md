# BlockSave

**The more neighbors, the more you save.** Get a better price when a crew is already on your street.

BlockSave starts from a job a home service business already has. It works out what the crew saves by staying on that street, turns that into a lower price for every home that joins, and uses Klaviyo to tell the neighbors. How they respond decides which street the business should try next.

Built by one person for the Klaviyo Winter 2027 Hackathon.

![Maria's calendar with one job booked, beside a map of nearby neighborhoods numbered from best to worst day](docs/images/calendar.png)

## Problem Statement

When I was younger, a friend and I ran a snow plowing and lawn mowing business. We had a "referral" system: customers got a discount if they told a friend to hire us too. Thinking about it again at a larger scale, I saw a gap. Businesses could save time and money by doing jobs in the same area, and neighbors could promote good businesses to the people they know. That is how BlockSave came to be.

Small home service crews lose hours of paid work driving between scattered jobs, while neighbors on the same street each pay full price for the same service. The fix isn't working longer hours or cutting pay. It is better timing and coordination, which big companies have software for and smaller ones usually don't. I wanted to build something that gives small crews an equal opportunity and fuller days of work, and passes the savings on to the neighborhood. Building on Klaviyo was key to bringing the idea to life.

A gutter cleaner drives 27 minutes to clean one house, then 27 minutes back. The neighbors need the same work, but nobody tells them the crew is coming. The business pays for the drive, and the homeowner pays for it in the price.

Grouping nearby jobs is not a new idea, and neither is a group discount. Three parts are hard for a small business, and they are what BlockSave is about:

- **Where do you start?** An empty group is hard to fill. A block starts with a customer who has already booked, so the crew is coming anyway.
- **What discount is fair?** Too small and nobody joins. Too big and the day loses money. The price comes from the crew minutes saved.
- **Which neighborhoods will answer?** Emailing everyone wastes money and annoys people. Klaviyo responses rank the neighborhoods, and decide who hears first.

## Solution Overview

1. **Plan.** Maria runs a gutter company. She already has a customer on Sherbrook Street, booked by phone. She puts the job on her calendar.
2. **Open a block.** She opens a block around that job, picks which nearby neighborhoods hear about it, and checks the suggested prices.
3. **Tell the neighbors.** Klaviyo emails homeowners there who asked for alerts. People who usually respond, and new sign-ups, get a first look. The rest hear a day later, only if spots are left. A flyer with a QR code reaches homes that have not signed up yet.
4. **Join.** Each neighbor sees the price now and the price if more homes join. When the price drops, it drops for everyone, including Maria's first customer.
5. **Learn.** Clicks, views and joins come back from Klaviyo and change which neighborhoods rank highest for her next day.

| The email a neighbor gets | The page it opens |
|---|---|
| <img src="docs/images/email.png" width="440" alt="Email: a crew will be near you on Thursday, January 7. The price starts at $146 and drops to $118 with 8 homes."> | <img src="docs/images/block-page.png" width="300" alt="The block page on a phone: the price now is $189, and $146 if you join. The price drops as more homes join."> |

### How the price is worked out

One trip saves the crew driving and setup time. BlockSave turns those minutes into money, gives customers a share (70% unless the business changes it), and splits it between the homes.

| Homes on the block | Each home pays |
|---|---|
| 1 | $189 |
| 2 | $146 |
| 3 to 4 | $132 |
| 5 to 7 | $123 |
| 8 | $118 |

These are the prices for the block in this README, which covers Sherbrook Street and Minnesota Street. Maria can change any of them, but a price can never rise as homes join.

### How neighborhoods are ranked

```
expected homes = people we can email x how often they respond x how often those join
expected day   = expected homes x price - crew time for the work and the drive
```

The best expected day comes first. A neighborhood with little history starts near the average, so one lucky click does not send it to the top. Every ranking has a "How is this ranked?" button that shows its real numbers. We never use income, age, race or any other demographic data.

After Maria's block, the responses from Klaviyo move Sherbrook Street from number 3 to number 2:

![Maria's calendar after the block, with the message: Sherbrook Street, Squirrel Hill is now number 2, up from number 3 after more responses and more joins](docs/images/ranking.png)

## Architecture / Design Decisions

```mermaid
flowchart LR
  B[Business<br/>calendar, prices, route] --> A[BlockSave app<br/>Next.js]
  H[Homeowner<br/>email link or flyer QR] --> A
  A <--> D[(SQLite<br/>bookings, addresses,<br/>event queue)]
  D -->|events and consent| K[Klaviyo<br/>flows, emails, segments]
  K -->|alerts and reminders| H
  K -->|clicks, views, joins, fatigue| A
```

**Stack:** Next.js, React, TypeScript, Tailwind, SQLite with Drizzle, the official Klaviyo Node SDK, and MapLibre with OpenStreetMap data.

- **Joining never waits for Klaviyo.** The booking and its event are saved together. The event is sent afterwards and retried if Klaviyo is down.
- **Every event has a fixed id,** so sending it twice does not create a duplicate.
- **Prices are locked when a block opens.** Nobody's price changes because a setting did.
- **The app decides when a reminder is due.** Each block has its own deadline, and someone may join in the meantime, so each reminder is checked again just before it is sent.
- **Nobody can sign someone else back up.** After a person stops our emails, ticking the box is not enough. Klaviyo asks them to confirm from their own inbox first, and until then the app holds back every email.
- **Private by default.** Street addresses never go to Klaviyo. A business sees an address only after that home joins. Counts under 5 show as "fewer than 5".

More decisions and the reasons for them are in [docs/decisions.md](docs/decisions.md).

## Klaviyo API / SDK Usage

Klaviyo knows each customer and how they respond. BlockSave adds what a service business knows: where the crew will be, who lives nearby, and a price those neighbors share. Together they decide who hears about a job, when, and where the crew goes next.

Everything goes through the official Node SDK (`klaviyo-api`).

| API | What we use it for |
|---|---|
| **Events** | Sends 9 custom events, such as `Crew Nearby`, `Deal Joined` and `Price Dropped`. Reads responses back every few minutes to update the ranking. A click counts for the block in the link, and clicks by email scanners are ignored. |
| **Profiles** | Saves neighborhood and services wanted. Subscribes people only right after they tick the consent box, and reads who has unsubscribed or confirmed. |
| **Flows** | Seven flows, each started by one of our events. |
| **Templates** | Seven emails that show live prices and how many homes are booked. |
| **Segments** | `Alert fatigue` finds people who ignored several alerts, so we stop alerting them. `Engaged neighbors` finds people who respond, and they hear about new blocks a day before the rest. |
| **Lists, Metrics, Accounts** | The homeowner list, a double opt-in list for people who had unsubscribed, looking up metrics, and the sender address. |

One command, `pnpm klaviyo:setup`, creates everything in a new account and is safe to run again.

![One homeowner's profile in Klaviyo: subscribed, with the alert, the click, the join, two price drops, the confirmation and the finished job in order](docs/images/klaviyo-profile.png)

| Email | When it is sent |
|---|---|
| Crew Nearby | A crew plans a day in your neighborhood |
| Deal Joined | You join a block |
| Price Dropped | Another neighbor joins and your price goes down |
| Closing Soon | You looked but did not join, and the block closes soon |
| Deal Confirmed / Deal Not Filled | The deadline passes |
| Job Completed | The work is done, with a link to share |

## Getting Started

You need Node 22 or newer and pnpm. You do **not** need a Klaviyo account: without a key, the app runs in demo mode with simulated people and shows each message it would send.

```bash
git clone https://github.com/rushil-singh24/blocksave.git
cd blocksave
pnpm install
pnpm run setup
pnpm dev
```

Open http://localhost:3000, choose **Sign in**, and pick a demo person. No other settings are needed.

To use a real Klaviyo account, follow [docs/klaviyo-setup.md](docs/klaviyo-setup.md). Only addresses you list yourself can ever be emailed.

## Demo

**[Watch the demo video](https://youtu.be/tRWw_NMk1F0)** (5 minutes).

**[Try the live demo](https://blocksave-demo.onrender.com)**. The first visit can take a minute while the free server wakes up.

The live demo gives every visitor their own copy of the sample data and never sends an email. **Take the guided tour** on the home page walks through these steps:

1. Sign in as **Maria**. On the calendar, choose Joan's job and **Open a block around this job**.
2. Add **Minnesota Street**, look at the prices, and open the block.
3. In a private window, sign in as **Dev** and join the block.
4. As Maria, choose **Simulate neighbors** and watch the price drop. Then choose **Advance to cutoff**.
5. Under **Route**, mark the homes as done.
6. On the calendar, choose **Refresh responses**. Sherbrook Street moves from number 3 to number 2.

**What is simulated:** the 60 homeowners, their history, the other companies, and the demo buttons that stand in for waiting. The neighborhoods and the map are real.

## Testing / Error Handling

```bash
pnpm test
pnpm typecheck
pnpm lint
pnpm format:check
pnpm exec playwright install chromium   # once
pnpm test:e2e                           # the whole demo story in a browser
```

More than 200 tests cover prices, ranking, privacy and booking. The ones we care about most:

- 20 separate processes try to take the last spot at the same moment. One gets it, and 19 are told the block is full.
- Klaviyo is unreachable. Joining still works, and each event goes out once when it is back.
- The same event sent twice counts once.
- Someone who opted out cannot be signed up again by a stranger who knows their address.
- An address that is not on the allowed list is never emailed.
- An automated accessibility scan (axe) of every screen finds no failures, and the main steps work with only a keyboard.
- One business cannot see another's customers, even by comparing totals.

### Known limits

- A new email address is not verified at signup. Someone who has opted out must confirm from their inbox, but a first-time address does not have to.
- Real emails go only to addresses on an allowed list. That is on purpose for the hackathon, so testing can never email a stranger. A real launch would remove it after adding verification.
- A home that joined but was not served does not get a message about it.
- Drive times are labeled estimates unless you add an OpenRouteService key.
- All dates use Eastern time.
- Payment happens directly between the homeowner and the business.

## Future Improvements

- Text messages for people who prefer them.
- "Fill my Thursday": suggest a full day from the calendar and past responses.
- Email verification and online payment.
- A hosted version with a proper database for many businesses.

## Credits and AI Use

- **AI:** built with Claude Code, which wrote code, tests and drafts under my direction. The app itself does not use AI.
- **Maps:** OpenFreeMap, OpenMapTiles and OpenStreetMap contributors.
- **Neighborhoods and address lookup:** US Census Bureau.
- **Fonts:** Overpass and Public Sans, under the SIL Open Font License.
- **Libraries:** listed in [package.json](package.json).
