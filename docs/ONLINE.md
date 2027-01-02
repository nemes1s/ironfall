# Online world: design

Status, 2027-01-01: the domain, the two Workers and accounts (passkeys, email codes) are built, the accounts closed to players, and battles with others need one (4a). The rest of the shared world (stage 4) and the admin page are a proposal. Co-op and duels as they are: [MULTIPLAYER.md](MULTIPLAYER.md).

One world all signed-in players share: its borders, raids and duels. The lance walks it in real time.

## Decisions
| Question | Choice | Why |
|---|---|---|
| One world or one each? | One, shared by all | Players meet, and a border one moves is moved for all. |
| How fast is real time? | 10 s a move | A contract is about 1½ minutes away: you play in one sitting. |
| Who applies the rules? | The server, with the game's own scripts | One copy of the rules. |
| Who fights the battles? | The player's browser. It sends its orders; the server plays them again and uses its own result | A false win, pay or repair cannot be sent. Half a second of CPU for a battle. |
| What becomes of co-op? | Raids: one place on the map, a bigger battlefield, a boss | The campaign it was played on goes. |
| What does a PVP loser lose? | A fixed stake in credits. Mechs come back as they went in | Losing hurts and never ends a run. |
| Ratings? | No. Tiers by lance value, and a count of won and lost | A rating needs many players. |
| What needs no account? | Training and a solo run saved in the browser, raids alone too | They run in the browser and cost the server nothing. Every battle on a server needs an account. |
| How much may one player use? | One battle at a time, on one device. See Limits | Nobody can use up the server. |
| Storage | One D1 database (SQL), kept in the EU | Included in the plan we pay for. |
| Live updates | The page asks every 20 s while a map is open, and after each action | No sockets. Walking is computed from the clock, so markers move between two answers. |
| Player sign-in | Our own, not Cloudflare Access | Access counts each person as a seat: free up to 50, then $7 each a month. |
| Passkey checking | `@simplewebauthn/server`, on the server only | Security code should not be home-made. |
| Email addresses | Never stored, only a keyed hash | A stolen database shows no address. The price is under Email hash. |
| Names | Generated callsigns, pick one of three | Nobody can type in a real name or a rude one. |

## Three Workers
| Worker | Address | Holds | Can reach |
|---|---|---|---|
| `world` | `iron-hunger.online` | The page, `/api/*`: accounts, runs, borders, replays | Database, email sending, `battles` |
| `battles` (today's `ironfall`) | `battle.iron-hunger.online` | `gate.mjs`, the Go container: raids and duels | Nothing, as now |
| `admin` | `admin.iron-hunger.online` | Status and admin page | Database, `battles` for its status |

- The login cookie belongs to `iron-hunger.online` alone, so browsers never send it to `battle.` or `admin.`.
- `world` and `admin` call `battles` over a service binding: private, no public address, no extra cost. Built (4a), one call `seat`: `open` a room, a new key to a `seat`, `ask` whether a player still has one and how long the next battle waits, `out` (signed out) and `leave` (account deleted). To come: lances with `open`, the `result`, `status`. The binding leads to a class with no address (`Rooms` in `worker.mjs`). `battles` never learns an account, an email or a cookie, and calls nobody.
- `gate.mjs` accepts one named origin, `https://iron-hunger.online`. Only `world` opens rooms. The gate keeps a list of them for 7 days and refuses a `/ws` to any other before the container starts. An invite link names the room by another name than the gate knows, so a link alone gets no further either.
- `npm run coop` has no gate and no accounts, as now: for your own network and the tests.
- Every deploy does `battles` first, then `world`: their builds must match. A deploy restarts running battles, so a change to accounts or admin alone must leave them be (stage 5).

## The domain
`iron-hunger.online`, registered at Cloudflare 2026-12-31. Each Worker gets its address by hand, once, so the deploy key in GitHub needs no rights over the domain.
- **Always Use HTTPS** is on (SSL/TLS → Edge Certificates) and must stay on: saves made over `http://` are separate from the `https://` ones, and passkeys and the login cookie need `https://`.
- A passkey works only on the address it was made for: none before the page is on `iron-hunger.online` for good.
- Sign-in codes come from `login@iron-hunger.online` (Email Sending). `privacy@iron-hunger.online` is forwarded to your own mailbox (Email Routing, free). Their DNS records do not collide.
- Local Storage belongs to an address too, so saves made on the old workers.dev one stay there; that address now sends you here.

## Sign-in
| Way | Flow | We keep |
|---|---|---|
| Passkey (first choice) | One tap; the browser offers the right one, no name to type. New: pick a callsign, make a passkey. | Its public key and id. No email needed. |
| Email code | Type the address, get a 6-digit code, type it in. New address: pick a callsign. | A keyed hash of the address |

- Either can be added to the other later. Passkey only: the page says once that losing it loses the account, and offers an email or a second passkey.
- Passkey: discoverable, user verification required, attestation `none`. Its user handle is the random player id.
- Code: good for 10 minutes, 5 tries, one use, only in the browser that asked for it. Kept as an HMAC. No links in the mail.
- **Email hash**: HMAC-SHA-256 of the address, trimmed and lower-cased, with a key that is a Worker secret, never in the database. A plain hash would not do: anyone can hash a list of known addresses and compare. The address itself is in memory while the code is sent, and in no table or log of ours.
  - We cannot write to players first: no warning before an unused account goes, and news of a data breach goes on the site.
  - `world` and `admin` hold the key, `battles` does not. Key lost or changed: every email sign-in stops working, passkeys go on. Keep a copy in a password manager.
- Limits: 3 codes an hour per address, 5 a minute per network, and 100 a day for everybody together, so nobody can use us to flood a mailbox. Known and unknown addresses get the same answer. While accounts are closed, an unknown address gets that answer but no mail, unless the creator password came with it.
  - The daily total can be used up on purpose: email sign-in then stops until the next day (UTC), passkeys go on.
- Session: 32 random bytes in a `__Host-` cookie (`HttpOnly`, `Secure`, `SameSite=Strict`); the database keeps only its SHA-256. Every `POST` also checks `Origin`.
- Changing the email, adding a passkey, exporting and deleting ask for a sign-in from the last 10 minutes. After it the page goes on with what was asked; deleting asks once more. The page says which account it shows, and the server refuses if another one is signed in by now.
- Where passkeys cannot work (`npm run phone` on a plain IP address, the claude.ai copy) the Online card is hidden. `wrangler dev` on `localhost` has passkeys and a local database.

## Real time
One number: a move is 10 s. Road 5 s, plains 10, hills 15, forest and marsh 20, mountain 30. Six moves make a **watch**: one minute of marching, what a day is in the game today.

- Tap a hex and the lance walks there. Tap another to turn, or stop. **End day** and the pool of moves go.
- A walk is kept as its path and the time it began. Nothing ticks on the server: whoever reads the run first brings it up to now, hex by hex, with the same rules. The solo run does the same with the device's clock.
- **Offline**: the lance finishes the walk it was ordered, stops at the first contact or event, and waits. Nothing attacks, wears or costs while it stands.

| Counts days today | Then |
|---|---|
| Supply −1, patrols move, events, drone ready | Each watch of marching or camping. Standing is free |
| Alert +1 every 4 days | Every 4 watches |
| Out of supply: half the moves | Half the speed |
| Camp: 3 moves, ends the day | One watch: patch 15%, alert −1, supply −1 |
| Withdraw: 2 moves. Events that cost moves | The same moves, as waiting: 20 s |
| Toll truce, regroup, cut-off factions | The same numbers, in watches |
| Two days of rest after a win | Gone |
| Repairs in the lab | At once, for credits, as now. No timers |
| Contract runs out: walk + 3 days | Walk + 30 minutes by the clock. One fought or run out is replaced: always three |
| 5 battles a landing; 14 days, forced lift, fine | Gone. Low supply and high alert send you home; lifting off clears alert |
| Patron districts pay each day | They pay with each contract won |
| Borders drift each day (`surfPush`) | Once a real day for each world, worked out when someone reads it |
| Jump to another world | At once, 150 cr, as now |

## Shared world
| Shared by all | Each player's own |
|---|---|
| World seed: the same hex maps for everyone | Lance, credits, standing, contracts, ship, crew |
| Who owns each of the 8 districts, who holds each of the 18 worlds | Enemy forces met, sites cleared, supply, alert |
| Where players are: the world; hex and path too if you are on that world | |
| Today's stronghold on each world; open challenges | |

- An online run is a new Contract Run. The solo run stays apart and cannot move in: **the server never takes a run, credits or unlocks from a browser.**
- A won contract flips its district for everyone, at once. If it changed hands meanwhile, the pay stays and the border does not move. Contracts on ground that changed hands are void, as today.
- A wipe with no mech left in the hangar ends the run, as now. The account and the world stay.

## Battles
A contract battle runs in the player's browser at fixed 1/60 s ticks with the portable math co-op uses.
1. `fight`: the server keeps the run as it is, picks the dice seed and opens the battle. Until it ends nothing else can be done with the run.
2. The page plays, and sends its new orders, each with its tick, every 10 s and when it is hidden. The server only adds to the list: what is sent cannot be taken back.
3. At the end the server plays the list on the run it kept and saves what comes out: credits, damage, salvage, crew, border. It does so once; a list that does not end the battle counts as a loss.

- A deploy changed the game meanwhile: the battle is void and the run is as before it. The server decides that, from the build it noted at the start.
- A changed page can still pause, see through fog, and rehearse a battle before it sends the orders. So it can win with patience what a good player wins at once. We accept that.

### One device at a time
Open the game on another device or in another window while you have a battle, and it goes on there. The one before stops and says so, with a button **Play here** to take it back.
- Raid or duel: `world` asks `battles` for a new key to your seat. The old key stops working and its page is dropped. Built (4a): asked each time the game opens signed in. An open lobby moves too.
- Contract battle: the new page gets the list, plays it up to where it ends and goes on, at most 10 s back. The old page learns it with the next orders it sends, which are refused.

## Limits
| What | Limit |
|---|---|
| Battles of any kind | Account only. One at a time for each player: the database has one row for each and numbers the claims to a seat; the battle server honours only the latest and gives up any other seat |
| Raids and duels | The next one may begin 5 minutes after the last began. Void ones do not count. Kept in the battle server's memory: it alone knows when a battle began, and it sleeps only after 10 idle minutes |
| Contract battles | One new one a minute, 30 minutes and 256 KB of orders at most. Orders may not be ahead of the clock, so a battle cannot be sent faster than it can be fought |
| Lobbies opened | 5 a minute for each player |
| The container | 2 duels and 200 rooms at a time. Full: try later, nothing is paid. Only `world` can wake it, and after a crash a page that has a seat |
| All replays together | 500 hours of battle a day (a raid counts three times). Then no new battle until the next day (UTC); open ones are still settled |
| Everything under `/api/` | 60 requests a minute for each network address, as now, and 60 for each player |

- Five minutes between contract battles would stop the map game: a contract is 1½ minutes away and half the battles are over in 1½. One a minute, never faster than it is fought, keeps a player under 1% of a CPU.
- One person can make many accounts. The last three rows hold then too: at worst the container costs about $55 a month and the replays about $10.

## Raids
- **Where**: one **stronghold** on each world, a hex deep in the holder's land, a new place each real day, from the world seed and the date. It is on everyone's map.
- **Who**: 1 to 4 players, four mechs in all: one each for four, two each for two, all four alone. They are your own, with fit, damage and pilot. Whoever opens the raid must stand on the hex; friends join by link from anywhere, if their lance stands still: with few players, hardly anyone is near.
- **Alone** it runs in the browser and is settled like a contract battle: no room, no container.
- **Battle**: lockstep as co-op is now: rooms, seats, orders in turns, rejoin. The map is 96×72 tiles, 2¼ times today's. Three stages: break the picket, knock out two relays, then the boss: a named commander in a far bigger hull, with guards.
- **Repairs**: each stage ends with a drop of repair crates (40% each, as today). Later one shop module, a repair drone for the drone bay, patches the mech next to it. No new mech class.

| | Easy | Hard |
|---|---|---|
| Built for | Four stock mechs, 7,500 cr | Four upgraded mechs, about 16,000 cr |
| Enemy | Normal tactics | Hard tactics, more guards, bigger boss |
| Each player gets | A high-risk contract's pay | Twice that, and a rare module |

- The force is fixed, not scaled to the lance as contracts are, so a better lance makes a raid easier.
- One reward for each player, world and real day. A win also flips the district, as a contract does.
- Losses as in a contract: a destroyed mech is gone for its owner, the rest come back damaged. If everybody leaves for 10 minutes, or it is not won in 30, the raid is lost.
- The server keeps all orders of the raid. `world` fetches them, plays them again and settles each player's run. It asks when a player comes back to the map, and every 5 minutes while a room is open, so closing the page does not avoid a loss.
- The battle server restarts: the raid is void, and everyone has the lance they came with.

## PVP
A duel between two accounts, from a list everyone sees or by link.

| Tier | Mechs | Stake |
|---|---|---|
| Friendly | The same four stock mechs for both, as today | Nothing |
| I | Your own, worth up to 5,000 cr | 500 cr |
| II | Up to 10,000 cr | 1,000 cr |
| III | Up to 20,000 cr | 2,000 cr |
| IV | No limit | 4,000 cr |

- Worth is the catalogue price of the mechs sent: hull, upgrades, modules that are not stock. The server adds it up. Damage does not count, so it cannot be used to slip into a lower tier. A cheaper lance may enter a higher tier.
- Post a challenge from anywhere while your lance stands still. It is listed for 10 minutes, with callsign, tier, won and lost. Starting anything else takes it down.
- Accepting takes the stake from both at once. The winner gets both. A draw, somebody not there within 2 minutes, or a server restart: each gets their own back. Leaving is losing; changing device is not.
- The battle is today's duel: mirrored map, a referee that tells each side only what it sees. Mechs start whole, without pilots, and go home as they were.
- Two players fight for a stake once a real day. Feeding an account from new ones is then not worth it: a new run can raise about 1,200 cr (320, and one mech sold), and an easy contract pays 1,570.

## The campaign goes
| Goes | Stays |
|---|---|
| The three missions, their briefings, **Campaign** on the menu, its save, restart and retry | Lab, briefing, debrief and pause: the run uses them |
| Co-op battles on those missions | Rooms, seats, turns: raids use them |
| Playtest's whole-campaign band | The three maps, moved to the tests: the balance bands and many tests are measured on them |

- Two logo parts are won in the campaign today (Cap helm, Iron hunger motto): contract wins give them instead.
- New players learn from the training (11 lessons), which then ends with **Start a run** instead of the campaign. What it does not teach is the map: the first landing shows three one-line hints (tap to walk, camp to patch, lift off to leave) and puts an easy contract nearest.

## Protocol (JSON over HTTPS, `/api/`)
| Request | Answer |
|---|---|
| `GET world` | Borders, strongholds, open challenges, players: callsign, world, hex, path |
| `GET run` | The run, brought up to now, and its `rev` |
| `POST act {rev, do, args}` | The run after the action, new `rev`, borders |
| `POST room {duel}`, `room/join {room}` | Built: opens or joins a battle → `{room, token, seatKey, duel}`: the invite, the room in `battles`, the key to the seat. Refused: `401 signed out`, `409` with `elsewhere` (another is open), `rest` (and how many seconds), `gone`, `full`, `started`. Raids and tiers add to it |
| `POST battle` | Built: your open battle, for this page from now on: a new key to the seat in `battles`; `{}` if there is none. Later also the orders so far |
| `POST orders {page, from, list}` | Adds to them. `409` if another page has the battle now |
| `GET me`, `GET names`, `POST new`, `new/done`, `in`, `in/done`, `out`, `export`, `delete`, `code`, `code/done`, `code/new`, `email/remove` | Built: sign-in and the player's own data (`server/world/api.mjs`) |

- `do` is a name from one table of allowed rules (`travelTo`, `surfMarch`, `fight`, …). The page runs the same rule at once, then takes the server's copy.
- An old `rev` (two tabs, two devices) gets `409` and the current run.
- Run and border are written in one transaction, each only if its `rev` is unchanged; else the rule runs again on fresh data, 3 times at most.
- The game's scripts are joined into the Worker when it is built. They keep their state in globals, so nothing may wait between loading a run and reading it out.

## Data
| Table | Columns |
|---|---|
| `players` | `id` (random), `callsign`, `email_hash` (or empty, unique), `created`, `seen` (day only), `won`, `lost` |
| `passkeys` | `id`, `player`, `public_key`, `counter` |
| `sessions` | `hash`, `player`, `signed_in`, `expires` |
| `challenges` | `challenge`, `what`, `player`, `callsign`, `expires`: a question to a passkey, 5 minutes, one answer |
| `codes` | `browser`, `email_hash`, `code_hmac`, `tries`, `proved`, `expires` |
| `mails` | `day`, `n`: how many we sent today, for the daily total |
| `runs` | `player`, `rev`, `world`, `hex`, `walk`, `data` (JSON, 14–18 KB) |
| `worlds` | `id`, `rev`, `own`, `holder`, `drifted` (day) |
| `rooms` | `id`, `kind` (contract, raid, duel), `setup` (seed, difficulty or tier, build), `orders`, `began`, `until` |
| `seats` | Built: `player` (one row each), `room` (what the invite names), `battle` (the room in `battles`), `opened` (when, and the number of the claim), `session` (which sign-in has it). Dropped after a day. Later: `lance` (as it went in), `stake`, `page` (which one has it) |
| `played` | `day`, `seconds`: battle replayed today, for the daily total |
| `deletions` | `player`, `what` (account or email), `at`: random id only |

`passkeys`, `sessions`, `runs` and `seats` go with their player (`ON DELETE CASCADE`). `runs`, `worlds`, `rooms`, `played`, `won` and `lost` come with the pieces that need them. A job drops codes older than an hour, expired sessions and questions, seats after a day, rooms two days after they end, and accounts unused for 24 months. No warning can be sent; the privacy page says so.

## Privacy
Not legal advice; have the text read once by someone who knows the law where you live, and ask about a minimum age.

### What is kept, and for how long
Little, but not nothing: a hash we hold the key to is still personal data (GDPR recital 26, pseudonymised), and so is an account's progress. The privacy page and deletion stay.

| What | Where | Until |
|---|---|---|
| Email, as a keyed hash | `players` | Removed by the player or on request |
| Passkey public key, callsign, run, day last seen | Database | Account deleted |
| Which battle with others the player was in last, when it was last opened, joined or taken over, and by which sign-in | `seats` | A day |
| A keyed hash of a callsign and when it last claimed a seat, so that older seat keys stay worthless | The battle Worker's storage | 12 hours, also after the account is deleted |
| Callsigns in a battle | The battle server, in memory | It sleeps, 10 minutes after the last visit |
| Deleted rows in database backups | D1 Time Travel, cannot be turned off | 30 days |
| Email a code was sent to, as a keyed hash | `codes`, also for people who never finish | 2 hours |
| The address itself | Cloudflare's email log | About 30 days |
| Each mail, whole | Cloudflare's **Email preview**, on for every new domain: must be switched off | 7 days |
| Address that bounced or reported spam | Cloudflare's suppression list | Until removed by hand |
| Deletion requests sent by mail | Your own mailbox | Delete them a month after the answer |
| Network address (IP) | Rate limits only, in memory | 1 minute |

Never in our database: email address, real name, password, IP address, device, payment. No analytics, no advertising. No file comes from another host, and requests are not logged (`invocation_logs` is `false`), only errors.

### Cookies
- No banner: there is one cookie, set only by signing in, and it is needed for that.
- That exemption covers a cookie that ends with the browser session. EU guidance (WP29 Opinion 04/2012) wants a choice for one that stays. So: a checkbox, off at first.

### Texts
The page's own text (`showPrivacy`, `js/account.js`) says what is stored today. This is the one for when the world is there.

Under the sign-in buttons:
> ☐ Keep me signed in (a cookie that stays 30 days)
> Signing in sets one cookie, used only to keep you signed in. If you use an email code, we use your address to send it and keep only a scrambled fingerprint of it, to know you next time. [Privacy]

Privacy page:
> **Who we are.** [name], [country]. Contact: privacy@iron-hunger.online.
> **What we store.** If you sign in by email: a scrambled fingerprint (keyed hash) of your address, not the address. Your passkey's public key, if you made one. Your callsign, your game progress, and the day you last played.
> **Why.** To sign you in and keep your place in the game (GDPR Art. 6(1)(b)). To limit abuse, your network address is held for one minute (Art. 6(1)(f)). We do not use any of it for advertising, and do not sell it.
> **What other players see.** Your callsign, where you are in the game, the mechs you bring to a battle, and how many duels you won and lost. Never your email.
> **Who handles it for us.** Cloudflare hosts the game and sends the sign-in codes, so it sees the address a code goes to. The database is in the EU; Cloudflare is a US company and works under the EU's standard contractual clauses.
> **How long.** Until you delete it, or 24 months after you last played. We cannot warn you before that, as we do not have your address. Copies in backups and mail logs are gone about 30 days later.
> **Your rights.** Under Account you can download everything, remove your email, or delete the account, at once. You can also write to us, and complain to your data protection authority.

### Deleting
| Action | Who | Effect |
|---|---|---|
| Remove email | Player, or admin on request | Hash gone. Needs a passkey on the account; without one the only choice is to delete the account, as nobody could sign in. |
| Delete account | Player, or admin on request | Player, passkeys, sessions, run, seats and open codes gone at once. Borders they moved stay; they name nobody. |
| Download my data | Player, or admin on request | One JSON file |

- A request by mail counts only from the address of the account: type the sender into the admin page, which hashes it and finds the account. Answer within a month, by law.
- After restoring a backup, everything in `deletions`, accounts and email hashes, is deleted again before the site opens. They are kept 31 days.
- Cloudflare's data processing agreement is part of its standard terms: nothing to sign.

## Admin and status
A Worker of its own behind Cloudflare Access. The public Worker has no admin code to attack.

| Page | Shows or does |
|---|---|
| Status | Players today, by world; raids and duels running (today's `/status`); codes sent, errors |
| Player | Find by email (typed in, hashed, compared) or callsign; remove email, delete, export, sign out everywhere |
| World | Borders; reset one world |
| Log | Which action on which player id, when. No emails. |

- Policy: include your email, and require **Gateway**, which means a device enrolled in your own Zero Trust team. The similar **WARP** rule also lets in the free consumer app.
- The Worker answers `403` when `ctx.access` is missing, so a wrong setting shuts the door instead of opening it.
- `/status` and `STATUS_PASSWORD` go away.
- Cost: free up to 50 people. A person is one seat, however many devices. Players take none.

Setup, once, in the Cloudflare dashboard:
1. Zero Trust: pick a team name and the Free plan.
2. Traffic settings: allow the Secure Web Gateway proxy. Device enrolment: your email only.
3. Install the Cloudflare One client on your computer and phone, sign in to the team, use Traffic and DNS mode.
4. Reusable components → Posture checks: add **Gateway**.
5. Workers → `admin` → Access → Protect this Worker, All traffic; policy as above.

## Cost
| | Included in the $5 plan | Beyond |
|---|---|---|
| Replayed battles: about 12 s of CPU for an hour of play | 30 million ms: about 2,500 hours of play a month | About 25 cents per 1,000 hours |
| Requests: every 20 s on the map, every 10 s in battle, about 300 an hour | 10 million: 33,000 hours of play | 30 cents a million |
| Database | 25 billion rows read, 50 million written, 5 GB: some 250,000 runs | By use |
| Raids and duels: one container | About 50 hours awake; 6 hours of a full CPU, which is 30 hours of duels. Raids use almost none | Half a cent an hour awake, 7 cents an hour of CPU |
| Service bindings | No charge | |
| Emails | 3,000 a month | $0.35 per 1,000 |
| Access | 50 people | $7 per person a month, for all of them |
| Domain | Not included | About $5 the first year, then about $28 a year |

New accounts start with a low daily email limit that Cloudflare does not publish. Passkeys first keeps us under it.

## Build order
Each row is one pull request into `main` that can be tried. 4b, 4c, 4e and 4f can be tried without an account.

| Piece | You can try | Done when |
|---|---|---|
| 4a. Battles need an account. **Built** | Sign in, open a duel or a co-op battle, open the game on your phone: it goes on there | Signed out, no room opens and the container is not woken. No password, no typed name. A second battle is refused while one is open and for 5 minutes after it began. In two real Chromes the second window takes the seat, the first says so and stays out |
| 4b. Real time on the map | The solo run: tap, watch the lance walk, close the page, come back | A walk read once after 10 minutes ends the same as one read every second. No day is left in the texts or rules. Playtest runs clean |
| 4c. Raid, alone | A stronghold in the solo run, easy and hard | Playtest's good player wins Easy in 60–95% with four stock mechs, Hard in 30–85% with 16,000 cr. Every stage and the boss can be reached on 200 seeds. You finish one on your phone |
| 4d. Raid together | Two to four accounts by link, stock mechs | Two real Chromes win one, one of them reloading halfway |
| 4e. The campaign goes | Menu: training, solo run, raid, duel. Training ends in a run | No campaign text, save or mode left in `js/`. Tests and bands still measure the three maps. A first landing always has an easy contract nearest |
| 4f. Battles played again | Reload in the middle of a battle and go on | Every battle of a playtest run, played again in Cloudflare's local runtime, gives the same run. A changed list gives its own result, never the one claimed |
| 4g. Shared world | A run on the server. Start a battle on the computer, finish it on the phone | Two browsers share a border flip. A made-up move and a false win are refused, an edited save changes nothing. Orders ahead of the clock, or from the page that lost the battle, are refused. Page and server agree after every rule in the table |
| 4h. Raids with your own mechs, in place of 4d's stock ones | Open one on the map, send a friend the link | Two accounts win; each gets the reward once and loses only their own mechs. Both closing the page still settles it. Server killed halfway: both lances as before |
| 4i. Duels for a stake | Post a challenge, accept it from a second account | The stake moves once and only once. Too valuable a lance is refused. Leaving loses, a killed server gives both stakes back |
| 4j. Repair drone (any time after 4c) | Buy it, take it on a raid | It patches the nearest damaged friend in a test, and the bands of 4c still hold |
| 5. `admin`, then open | The status page | It answers `403` without Access. An account-only deploy leaves a battle running. Then `OPEN` is `yes` |

Until then the way in is `iron-hunger.online/#account`, and a new account takes the creator password (`OPEN` in `wrangler.world.jsonc`). The other way in is a battle: who opens or joins one signed out is asked to sign in. That password does nothing else. It goes when `OPEN` is `yes`.

Before `OPEN` is `yes`: a name and country in `RUN_BY` (`js/account.js`), the minimum age answered, and `privacy@iron-hunger.online` forwarded to a mailbox someone reads.

## Checked (throwaway tests on the current code, one Mac)
| Check | Result |
|---|---|
| Solo battles won by a bot, played again from the run, the dice seed and the orders | Same end and same run after it: 12 of 12 in the test harness, then 18 others, 18 of 18 in each of Node, Cloudflare's local runtime and Safari's engine |
| Cost of that | 2.8 ms of CPU for a second of battle, half a second for the dearest whole battle; 14 MB of memory held |
| Size of an order list | 0.6–7.7 KB (a bot's) |
| Distance to a contract, 450 landings | Half within 9 moves, nine in ten within 11.5, the farthest 21. Farthest hex: half within 18.5 |
| Length of a battle | A bot's: 18–142 s, half under 86 s. Yours may be longer |
| A 96×72 map from today's generator | 60 of 60 made, every enemy reachable, 8–38 ms each. But targets stay as near as now (39 tiles, 37 today): a raid needs its own distances |
| A battle there with 27 enemies, none of our mechs able to die | 22 ms a second, against 9 ms for 13 enemies on today's map: the page has 1,000 |
| Lance worth in the first three battles of a run | 3,500–7,500 cr. Four stock mechs: 7,500; every upgrade on one mech: 8,450 |
| Pay on a first landing, 60 runs | Half pay at least: low risk 1,570 cr, middle 1,900, high 2,600 |
| All rules on two copies, one from saved text each time | 2,400 of 2,400 travel and surface actions the same, 1.4 ms each |
| The same seat opened in a second window, `server/room.go` | The newer page has it, the older is told `moved` and dropped (the two-browser test of 4a) |
| Cloudflare's prices and limits | Read in its documentation: 30 s of CPU a request, 5 minutes if asked for (a long raid's replay needs that); 128 MB of memory |

Assumed, not checked:
- Cloudflare's CPU is three times slower than this Mac, and an hour of play has 15 battles of 90 s. The cost of replays follows from both.
- A deployed Worker holds the game within its 128 MB: the local runtime does not enforce it.
- Firefox's engine replays the same; a raid's replay (only contract battles were tried); lab, shop and hiring rules on the server.
- The 96×72 ground picture on a phone: two pictures of 28 MB, 12.5 MB each today. 4c shows it.
- A raid takes 5 to 10 minutes. Its strength, the tiers and the stakes are first guesses for playtest and you to correct.
- Whether a logged error still names the visitor's address; `ctx.access` on a deployed Worker; how fast borders flip with many players.

## Left out
Ratings, ranking lists, seasons, chat, friends, typed names, trading, sockets for the map, fights that start by meeting on a hex, repair timers, a repair mech class, cloud copies of solo saves, moving a solo run online.
