# Online world: design

Status, 2027-01-01: the domain, stages 1 and 2 and accounts with passkeys and email codes (3a, 3b) are built, the accounts closed to players; the rest is a proposal. Co-op and duels as they are: [MULTIPLAYER.md](MULTIPLAYER.md).

One world all signed-in players share: its borders, and where everyone is. Sign-in by passkey or email code. Solo play stays as it is: no account, saved in the browser.

## Decisions
| Question | Choice | Why |
|---|---|---|
| One world or one each? | One, shared by all | Decided 2026-12-31: players meet, and a border one moves is moved for all. |
| Where does it run? | Three Cloudflare Workers: `world`, `battles`, `admin` | Battles never see an email or a login cookie. An account change does not end battles. |
| Who applies the rules? | The server, with the game's own scripts, as the duel referee does | One copy of the rules. Checked: see Checked. |
| Who fights the battles? | Solo battles still run in the player's browser; co-op and duels as now | Running every solo battle on a server costs CPU for each player. The price is under Trust. |
| Storage | One D1 database (SQL), kept in the EU | Included in the plan we pay for. Deleting a player is one statement. |
| Live updates | The page asks every 20 s while a map is open, and after each action | No sockets to keep. Add them when players need to see each other move. |
| Player sign-in | Our own, not Cloudflare Access | Access counts each person as a seat: free up to 50, then $7 each a month. |
| Passkey checking | `@simplewebauthn/server`, on the server only | Security code should not be home-made. The browser side is native. |
| Email addresses | Never stored, only a keyed hash | A stolen database or backup shows no address. The price is under Email hash. |
| Names | Generated callsigns, pick one of three | Nobody can type in a real name or a rude one. |

## Three Workers
| Worker | Address | Holds | Can reach |
|---|---|---|---|
| `world` | `iron-hunger.online` | The page, `/api/*`: accounts, world, positions | Database, email sending |
| `battles` (today's `ironfall`) | `battle.iron-hunger.online` | `gate.mjs`, the Go container: co-op and duels | Nothing, as now |
| `admin` | `admin.iron-hunger.online` | Status and admin page | Database, `battles` for its status |

- The login cookie belongs to `iron-hunger.online` alone, so browsers never send it to `battle.` or `admin.`.
- `admin` calls `battles` over a service binding: private, no public address, no extra cost.
- `battles` keeps its Worker name, so its container and signing key do not move. `gate.mjs` accepts one named origin, `https://iron-hunger.online`, and the page's Content-Security-Policy allows `battle.iron-hunger.online`. The creator password stays.
- Every deploy does `battles` first, then `world`: their builds must match. Still to do in stage 3: a change to accounts or admin alone leaves running battles be. Today every deploy restarts them.
- Co-op and duels stay anonymous: link, typed name, nothing stored.

## The domain
`iron-hunger.online`, registered at Cloudflare 2026-12-31. Each Worker gets its address by hand, once, so the deploy key in GitHub needs no rights over the domain.
- **Always Use HTTPS** is on (SSL/TLS → Edge Certificates) and must stay on: saves made over `http://` are separate from the `https://` ones, and passkeys and the login cookie need `https://`.
- A passkey works only on the address it was made for: none before the page is on `iron-hunger.online` for good.
- Sign-in codes come from `login@iron-hunger.online` (Email Sending). `privacy@iron-hunger.online` is forwarded to your own mailbox (Email Routing, free). Their DNS records do not collide.
- Local Storage belongs to an address too, so saves made on the old workers.dev one stay there; that address now sends you here. No transfer button: on 2027-01-01 the owner was the only player.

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
- Changing the email, adding a passkey, exporting and deleting ask for a sign-in from the last 10 minutes. After it the page goes on with what was asked; deleting asks once more.
- Where passkeys cannot work (`npm run phone` on a plain IP address, the claude.ai copy) the Online card is hidden. `wrangler dev` on `localhost` has passkeys and a local database.

## World and position
| Shared by all | Each player's own |
|---|---|
| World seed: the same hex maps for everyone | Lance, credits, standing, contracts, ship |
| Who owns each of the 8 districts, who holds each of the 18 worlds | Enemy forces met, sites cleared, the 14-day count |
| Where players are: the world; the hex too if you are on that world | |

- An online run is a new Contract Run in the shared world. Solo runs cannot move in: their maps come from their own seed.
- **The server never takes a run, credits or unlocks from a browser.** Any player can edit what their own browser stores, and no site can stop that. Solo it harms nobody; co-op and duels already start from stock mechs and read no save.
- A won contract flips its district for everyone, at once. If it changed hands meanwhile, the pay stays and the border does not move. Contracts on ground that changed hands are void, the rule `surfFlip` has today.
- Clock: a player's days pass only for that player. The drift of borders between factions (`surfPush`) leaves the player's day and runs once a real day for every world.
- Players on one hex see each other; nothing else happens yet.
- A wipe ends the run as now. The account and the world stay.

### Protocol (JSON over HTTPS, `/api/`)
| Request | Answer |
|---|---|
| `GET world` | Borders, players: callsign, world, hex |
| `GET run` | The run and its `rev` |
| `POST act {rev, do, args}` | The run after the action, new `rev`, borders |
| `GET me`, `GET names`, `POST new`, `new/done`, `in`, `in/done`, `out`, `export`, `delete`, `code`, `code/done`, `code/new`, `email/remove` | Built: sign-in and the player's own data (`server/world/api.mjs`) |

- `do` is a name from one table of allowed rules (`travelTo`, `surfMarch`, `takeContract`, …). The page runs the same rule at once, then takes the server's copy.
- An old `rev` (two tabs, two devices) gets `409` and the current run.
- Run and border are written in one transaction, each only if its `rev` is unchanged; else the rule runs again on fresh data, 3 times at most.

### Trust
- The server decides position, credits, prices, contracts and pay. It knows which contract is being fought, and takes one result for it.
- **A changed page can still claim a win it did not earn**, and so move a border. Limits: pay from the server's own contract, not sooner than a battle can last, a daily cap on flips per player.
- The cure is stage 5: send the orders along, and let the referee replay the battle.

## Data
| Table | Columns |
|---|---|
| `players` | `id` (random), `callsign`, `email_hash` (or empty, unique), `created`, `seen` (day only) |
| `passkeys` | `id`, `player`, `public_key`, `counter` |
| `sessions` | `hash`, `player`, `signed_in`, `expires` |
| `challenges` | `challenge`, `what`, `player`, `callsign`, `expires`: a question to a passkey, 5 minutes, one answer |
| `codes` | `browser`, `email_hash`, `code_hmac`, `tries`, `proved`, `expires` |
| `mails` | `day`, `n`: how many we sent today, for the daily total |
| `runs` | `player`, `rev`, `world`, `hex`, `data` (JSON, about 14 KB) |
| `worlds` | `id`, `rev`, `own`, `holder` |
| `deletions` | `player`, `what` (account or email), `at`: random id only |

`passkeys`, `sessions` and `runs` go with their player (`ON DELETE CASCADE`). `runs` and `worlds` come with stage 4. An hourly job drops codes older than an hour, expired sessions and questions, and accounts unused for 24 months. No warning can be sent; the privacy page says so.

## Privacy
Not legal advice; have the text read once by someone who knows the law where you live, and ask about a minimum age.

### What is kept, and for how long
Little, but not nothing: a hash we hold the key to is still personal data (GDPR recital 26, pseudonymised), and so is an account's progress. The privacy page and deletion stay.

| What | Where | Until |
|---|---|---|
| Email, as a keyed hash | `players` | Removed by the player or on request |
| Passkey public key, callsign, run, day last seen | Database | Account deleted |
| Deleted rows in database backups | D1 Time Travel, cannot be turned off | 30 days |
| Email a code was sent to, as a keyed hash | `codes`, also for people who never finish | 2 hours |
| The address itself | Cloudflare's email log | About 30 days |
| Each mail, whole | Cloudflare's **Email preview**, on for every new domain: must be switched off | 7 days |
| Address that bounced or reported spam | Cloudflare's suppression list | Until removed by hand |
| Deletion requests sent by mail | Your own mailbox | Delete them a month after the answer |
| Network address (IP) | Rate limits only, in memory | 1 minute |

Never in our database: email address, real name, password, IP address, device, payment. No analytics, no advertising.

### Two leaks, closed in stage 1
1. Fonts came from Google, which handed Google every visitor's IP address. They are our own files now, `assets/fonts/`, licence beside them.
2. The log of every request kept the IP address for 7 days. `invocation_logs` is `false` in `wrangler.jsonc`; errors are still logged.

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
> **What other players see.** Your callsign and where you are in the game. Never your email.
> **Who handles it for us.** Cloudflare hosts the game and sends the sign-in codes, so it sees the address a code goes to. The database is in the EU; Cloudflare is a US company and works under the EU's standard contractual clauses.
> **How long.** Until you delete it, or 24 months after you last played. We cannot warn you before that, as we do not have your address. Copies in backups and mail logs are gone about 30 days later.
> **Your rights.** Under Account you can download everything, remove your email, or delete the account, at once. You can also write to us, and complain to your data protection authority.

### Deleting
| Action | Who | Effect |
|---|---|---|
| Remove email | Player, or admin on request | Hash gone. Needs a passkey on the account; without one the only choice is to delete the account, as nobody could sign in. |
| Delete account | Player, or admin on request | Player, passkeys, sessions, run and open codes gone at once. Borders they moved stay; they name nobody. |
| Download my data | Player, or admin on request | One JSON file |

- A request by mail counts only from the address of the account: type the sender into the admin page, which hashes it and finds the account. Answer within a month, by law.
- After restoring a backup, everything in `deletions`, accounts and email hashes, is deleted again before the site opens. They are kept 31 days.
- Cloudflare's data processing agreement is part of its standard terms: nothing to sign.

## Admin and status
A Worker of its own behind Cloudflare Access. The public Worker has no admin code to attack.

| Page | Shows or does |
|---|---|
| Status | Players today, by world; battles running (today's `/status`); codes sent, errors |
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
| Emails | 3,000 a month | $0.35 per 1,000 |
| Database, Workers, service bindings | Far more than a few thousand players use | By use |
| Access | 50 people | $7 per person a month, for all of them |
| Domain | Not included | About $5 the first year, then about $28 a year |

New accounts start with a low daily email limit that Cloudflare does not publish. Passkeys first keeps us under it.

## Build order
| Stage | Done when |
|---|---|
| 1. Close the two leaks (done) | A test finds no outside host in the page or its Content-Security-Policy; `invocation_logs` is off |
| 2. `world` and `battles` apart (done) | Two-browser co-op and duel pass across the two addresses |
| 3a. Passkey accounts, privacy page, download, deletion (done) | Sign-in passes in a real Chrome (virtual authenticator); after a delete no table holds the id, `deletions` aside |
| 3b. Email codes (done) | Code sign-in passes in a real Chrome. A search of every table never finds the address, and after a delete not its hash |
| 3c. `admin` | It answers `403` without Access. An account-only deploy leaves a battle running |
| 4. Online world | Two browsers share a border flip; a made-up move is refused; an edited save in the browser changes nothing online; page and server agree after every rule in the table |
| 5. Replayed battles; meeting on a hex opens a co-op or duel | A false win is refused |

Stages 3 and 4 open to players together: an account alone has no use. Until then the way in is `iron-hunger.online/#account`, the menu shows an account only to who is signed in, and a new one takes the creator password (`OPEN` in `wrangler.world.jsonc`).

Before `OPEN` is `yes`: a name and country in `RUN_BY` (`js/account.js`), the minimum age answered, and `privacy@iron-hunger.online` forwarded to a mailbox someone reads.

## Checked (2026-12-30, throwaway test on the current code)
| Check | Result |
|---|---|
| All 67 scripts but the page loop, loaded with no page, in Node | 18 ms; 890 KB, 277 KB gzipped (a Worker may have 10 MB) |
| 40 runs × 60 travel and surface actions, played on one copy, and on a second from saved text each time | 2,400 of 2,400 the same; 1,132 of them were refusals, the same on both |
| Time per action | 1.4 ms average, 18 ms worst |
| Size of a run after landing | 14 KB, 4.4 KB gzipped |

Not checked: whether a logged error still names the visitor's address (look at one in the dashboard before the privacy page goes up); inside a Worker (it has no `new Function`, so the scripts are joined at build time); Safari against the server; lab, shop, crew and salvage rules; `ctx.access` on a deployed Worker; how fast borders flip with many players.

## Left out
Cloud copies of solo saves, live movement, chat, friends, typed names, trading, fights between players on the map, seasons.
