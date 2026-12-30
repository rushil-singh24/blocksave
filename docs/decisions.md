# Decisions

| Date | Decision | Why |
|---|---|---|
| 2026-12-22 | TypeScript 6.0 and ESLint 9, not the newest majors | Next's lint config supports TypeScript below 6.1; ESLint 9 matches its plugins |
| 2026-12-22 | `better-sqlite3` build script is turned off | The package ships prebuilt binaries, so nobody needs a compiler to run the project |
| 2026-12-22 | `subscriptions:read` is not requested | Current docs use it only for suppression jobs, which we never call |
| 2026-12-22 | One active join per *normalized address*, not per person | Two people in one home should not take two spots or lower the price twice |
| 2026-12-22 | `peak_homes` is stored on the deal | Keeps a reached price after someone cancels |
| 2026-12-22 | The outbox row id is Klaviyo's `unique_id` | A retry can never create a second event |
| 2026-12-22 | A local-only auth secret is built in, and refused on public addresses | A fresh clone runs with no setup, without weakening a real deployment |
| 2026-12-22 | Customers get 70% of the savings by default, not 50% | Owner asked for bigger price steps. The formula is unchanged, and the owner can move the slider |
| 2026-12-22 | The demo shop is near Crafton, about 25 minutes from 15217 | A shop next door saves almost no driving, so there would be nothing to discount |
| 2026-12-22 | Response rates count one response per person per deal, only for people who were alerted | Keeps a rate from passing 100% when someone joins from a flyer |
| 2026-12-22 | Flyer advice is judged on a day that just reaches the minimum | The email estimate cannot see homes that flyers would bring |
| 2026-12-22 | Expected prices are blended between whole homes | Rounding let 2.4 expected homes outrank 2.6 |
| 2026-12-22 | A joiner must be in the deal's area or within 1 mile of its center | Census boundaries can split a street down the middle |
| 2026-12-22 | Visits are reported by the page after it loads | Email link scanners fetch pages without running them, and should not count as interest |
| 2026-12-22 | People with a `.test` email are marked simulated | That domain is reserved and can never receive mail |
| 2026-12-22 | The planner is a list beside a map, with an eight-week picker | Owner asked for it. Crews book ahead, so the ranking is calculated for the chosen week |
| 2026-12-22 | Homes are never listed or rated before they join | A business sees counts first, and a name and address only after that home joins |
| 2026-12-22 | Counts under 5 are removed on the server | The browser never receives them, so they cannot be read from the page source |
| 2026-12-22 | Map tiles come from OpenFreeMap, with a plain fallback | Free and keyless. Its credit line must stay visible, including in the video |
| 2026-12-22 | MapLibre's worker is served from the installed package | The bundler does not find it, and this keeps versions matched |
| 2026-12-22 | Engagement is read as one event stream and sorted in the app | Klaviyo's Get Events endpoint cannot filter by a custom metric |
| 2026-12-22 | A simulated person's `Crew Nearby` event counts as a received email | They have no inbox, so Klaviyo's own `Received Email` never fires for them. Real people count only when the email is delivered |
| 2026-12-22 | Emails are written once and filled with either Klaviyo tags or real values | The preview in the app cannot drift from the email in Klaviyo |
| 2026-12-22 | Conditions in emails wrap whole elements | Klaviyo rewrites HTML on save, which breaks a condition placed inside a tag |
| 2026-12-22 | Templates carry a fingerprint, and setup also updates the copy inside each flow | Klaviyo changes stored HTML, and a flow sends its own copy of the template |
| 2026-12-22 | Booking events go to Klaviyo for everyone, with `email_ok` deciding who is emailed | Results stay complete, and only people who ticked the box get mail |
| 2026-12-22 | A person's events wait until their consent is recorded, and consent older than an hour is dropped | A flow skips people who are not subscribed yet, and a late subscribe could undo an unsubscribe |
| 2026-12-22 | Events for deals this database does not know are ignored | Klaviyo keeps old rehearsals after a local reset |
| 2026-12-22 | Only a first name goes to Klaviyo | Nothing there needs a surname or an address |
| 2026-12-22 | The list uses single opt-in | The consent box on our page is the opt-in, and its wording and time are stored |
| 2026-12-27 | QR codes are drawn by `uqr` (MIT) as SVG | No dependencies, and vectors print sharply |
| 2026-12-27 | Maria picks the number 3 neighborhood in the demo | It lets the ranking visibly change, which is the point of the app |
| 2026-12-27 | The map can be shaded by sign-ups, never by addresses | Shows interest without revealing a home before it joins |
| 2026-12-27 | Signup refuses an email that is already in use, and attaches nothing | There is no email verification, so the person has not shown the address is theirs |
| 2026-12-27 | Signup writes the account, home or shop, and consent in one transaction | A failure never leaves a half-made account |
| 2026-12-27 | Only a person's newest choice about email is sent to Klaviyo, and a stop is retried until it works | An older request must never undo a newer one |
| 2026-12-27 | Stopping also ends booking emails, and the page says so | That is how a Klaviyo unsubscribe works |
| 2026-12-27 | Visits from a homeowner's own page count as links, not email | Otherwise the email response rate would be too high |
| 2026-12-27 | A new shop loads up to 12 nearby areas from the free Census services | Shops outside the demo area need neighborhoods too. Setup still succeeds if this fails |
| 2026-12-27 | Sign-up shading uses fixed bands, and under 5 is one plain band | A shade always means the same thing, and small counts stay hidden |
| 2026-12-27 | Flyers print no join count | It would be out of date as soon as someone joins |
| 2026-12-27 | The discount is measured from the block's first price, not today's shop price | Later price changes must not rewrite past results |
| 2026-12-27 | Email or flyers is called better only when the likely ranges do not overlap | Small samples should not produce confident advice |
| 2026-12-27 | Blocks with 1 to 4 alerts are left out of email totals | Nobody can subtract to find a hidden count |
| 2026-12-27 | Completed blocks still fill their week in the planner | Finishing a day early should not make that week look free |
| 2026-12-27 | Everyone on a block pays the same price, including a customer the business booked elsewhere | Owner's choice. That first customer then has a reason to tell neighbors |
| 2026-12-27 | An outside customer is a home on the block with no homeowner record | They never agreed to hear from BlockSave, so nothing about them can reach Klaviyo |
| 2026-12-27 | A block around an existing job needs only one neighbor by default | The crew is going there anyway |
| 2026-12-27 | Prices change at 1, 2, 3, 5 and 8 homes | Later steps were only a dollar or two. A range uses the discount its smallest size earned, so it never gives away more than was saved |
| 2026-12-27 | Savings include setup time as well as driving | Unloading once is a real saving. The owner enters the minutes |
| 2026-12-27 | The owner can replace the suggested prices, but prices can never rise as homes join | It is their business, and homeowners are promised the price only goes down |
| 2026-12-27 | One block can cover up to 5 nearby neighborhoods with one shared price | Every join helps everyone. Farther homes save less driving, so the suggested discount shrinks |
| 2026-12-27 | Combined totals show a neighborhood only when at least 3 companies besides the viewer worked there | Subtracting your own numbers must not reveal one competitor |
| 2026-12-27 | The app times reminders, not a Klaviyo delay | Every block has its own deadline, and people may join in between. Each reminder is checked again just before it is sent |
| 2026-12-27 | Someone who joins without an account gets a signed link to that booking | Otherwise they could not leave, and we promise they can |
| 2026-12-27 | Extra neighborhoods must be within about 10 minutes' drive, and a block needs 2 days' notice | Longer hops eat the savings, and neighbors need time to answer |
| 2026-12-27 | Owner prices are whole dollars | Emails and flyers stay easy to read |
| 2026-12-27 | A simulated block with extra neighborhoods draws most of its joins from the main one | It is where the job is, and it keeps the demo story steady |
| 2026-12-27 | A suggested price is raised when one more home would otherwise earn the business less | At $113 for 8 homes a full block earned less than 7 homes did. The owner agreed |
| 2026-12-27 | Alert fatigue for simulated people counts only alerts this database sent | Klaviyo remembers test runs from before a reset, which pushed Sherbrook Street down to number 4. Real people keep the full rule |
| 2026-12-27 | The public demo gives each visitor their own in-memory copy of the sample data | Visitors cannot break each other's demo, nothing is kept, and the app needs no changes to its screens |
| 2026-12-27 | The public demo refuses to start with a Klaviyo key | It can never send an email, whoever visits |
| 2026-12-27 | Accessibility was checked with axe on every screen and six of the seven emails, and by keyboard on the main steps | No failures were left. axe is not a dependency, because its license is not on our list |
| 2026-12-27 | After a stop, only a double opt-in from that inbox turns emails back on, from any form or page | Anyone can type an address, and the subscribe call clears earlier unsubscribes. The app also holds back every email until Klaviyo reports the confirmation |
| 2026-12-27 | Klaviyo is asked whether someone has unsubscribed right before each subscribe | They may have unsubscribed minutes ago, before we read it back |
| 2026-12-27 | A confirmation email is asked for at most once a day per person | Someone else's form entries must not flood an inbox |
| 2026-12-27 | Engaged people and people who have never had an alert hear first, the rest 24 hours later if spots are left | Fewer wasted emails. New people have had no chance to respond yet. Everyone hears at once when waiting would leave under a day to answer |
| 2026-12-27 | A click counts for the block in its link, and clicks Klaviyo marks as bots are ignored | The last alert someone received is only a guess. Klaviyo's own segments still count bot clicks |
| 2026-12-27 | With Klaviyo, responses are read every 5 minutes, and rank changes are measured against one saved standing for a day | Small updates would otherwise hide the change they add up to |
| 2026-12-27 | "Simulate neighbors" also plays the next day, when the rest of the neighborhood hears | A demo cannot wait a day |
| 2026-12-29 | Block pages use the `same-origin` referrer policy, not `no-referrer` | Private links still never reach other sites. With `no-referrer`, a form sent before the page finished loading was refused |
| 2026-12-29 | A person Klaviyo already knows by email keeps that profile, and it takes our id | Klaviyo starts a second profile when the same email arrives with a new id, which splits their history |
| 2026-12-30 | Prettier formats the code at 110 characters, and GitHub checks it | Long lines were hard to read. Markdown, fixtures and generated files are left alone |
