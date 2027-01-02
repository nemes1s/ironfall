# Multiplayer: design

Co-op first; [Duel](#duel), one lance against another, is at the end and works differently.

Built: `server/` (Go), `js/coop.js`, `js/orders.js`, `js/portable-math.js`, `js/powers.js`. Internet hosting: `server/cloudflare/`, deployed from `main`.

One lance of 4 mechs, shared by 2–4 players against the AI. A small Go server orders commands; every browser runs the same battle.

## Decisions
| Question | Choice | Why |
|---|---|---|
| Who simulates? | Every browser, in lockstep | The sim is ~2,300 lines of seeded JS. A Go or Rust copy would have to match it forever. |
| What does the server do? | Rooms, seats, command order, clock, relaying snapshots | It never knows what a mech is, so new content needs no server change. |
| Go or Rust? | Go | The server is small and mostly waits on sockets; `net/http` and `crypto/rand` cover all but WebSocket. |
| Dependencies | One: `github.com/coder/websocket` | Go's standard library has no WebSocket. |
| Storage | Memory only | A battle lasts 5–10 minutes. A server restart ends running battles. |
| Link or PIN? | Unguessable link, no PIN | Either meets the requirement; the link is one step fewer for guests. |

Rejected: host's browser as the authority (a locked phone would freeze everyone); running the JS sim inside Go (slow, and still a second runtime to keep in step).

## Measured (2026-12-25, throwaway test on the current code)
| Check | Result |
|---|---|
| Two headless games, same commands, different window, graphics, sound, camera and selection | Identical state in all 3 missions (284 s, 297 s, 600 s of battle) |
| Safari's engine vs Chrome's, 200,000 inputs per function | `sin cos atan2 acos hypot` differ; `sqrt` and `** 2` match |
| `sin` off by one last digit in one of two games | Battle state differs within 40 ticks (0.7 s) |
| Own versions of those five, built from `+ - * / sqrt` only | Same bits in both engines, within 5e-13 of native |
| Snapshot at 90 s loaded into a fresh game, then 60 s more | Identical in all 3 missions; 48–63 KB, 7–9 KB gzipped |
| Cost of a tick on this Mac | 0.4–0.9 ms average, 26 ms worst; budget is 16.7 ms |

Not measured: a whole battle in real Safari or Firefox, and tick cost on a phone.

## Player flow
1. Menu → new **Co-op** card → pick mission and difficulty → **Create**.
2. Lobby shows the link with Copy / Share (`navigator.share` on phones), the players, and who has which mech.
3. Guests open the link and press Join. Only then does the page take a place, as chat apps open links in a browser of their own. Each has a colour.
   - Hosted: creator and guests need an account. Who is signed out signs in first, and then lands in the battle. Players show their callsigns.
   - `npm run coop`: no accounts, the link is enough; players are "Player 1–4".
4. Tap any mech to swap it with one of yours. Everyone presses Ready; the creator presses Start.
5. After the battle: result, then **Again** or **Next mission** in the same room, same link.

| Players | Mechs |
|---|---|
| 2 | 2 each: Hare + Lancer / Bulwark + Mortar |
| 3 | Creator has 2, the others 1 each |
| 4 | 1 each |

First version uses the three campaign missions with stock mechs. It never reads or writes the solo campaign or Contract Run saves.

### In battle
- You select and order only your mechs. All four cells stay on screen; tapping a teammate's cell moves the view there.
- Sight is shared, as it is now for the lance. Friendly fire stays on.
- Anyone can pause or resume; the screen says who did.
- Lost connection: the mechs hold position and return fire. After 15 s they pass to the player with the fewest; they go back on return. The others see who is missing, with the time left, until they are back.
- Leaving (pause screen, asked first): the seat is given up and the mechs pass on the next turn. The leaver's own pause is lifted.

## Link and access
- Link: `https://<host>/#coop=<room>`, 128 random bits (22 characters). It sits after `#`, so it never reaches access logs or Referer headers.
- Each player also gets a private seat key (`sessionStorage`, with a copy in `localStorage`), so a reload returns to the same seat and nobody else can take it.
- Two kinds of room, told apart by who opened them:

| | Hosted: with accounts | `npm run coop` |
|---|---|---|
| Opened by | `world`, for who is signed in: `POST /api/room` | Anyone: `POST /rooms` |
| A seat | From `world` only: `POST /api/room/join` | Anyone with the link |
| The link names | An invite. The room's name in the battle server is another one, told only to who has a seat: a link alone cannot wake the container | The room itself |
| Name | The callsign, signed into the seat key | None |
| One place for each | Account | Browser |

- **Another window or device** (`POST /api/battle`, asked when the game opens while signed in): the seat gets a new key, the old one stops working, its page is told `moved` and dropped. It says so and offers **Play here**; it never comes back by itself. That goes for an open lobby too. Without accounts the same happens between two windows of one browser.
- Every claim to a seat has a number that only goes up for its player (`seats.opened`). The battle server honours the latest one, in whatever room, and gives up any seat from before it: so nobody has two seats, whichever request arrives first.
- Signing out takes the key of this browser's seat along; the seat waits for the player's next sign-in. Deleting the account gives it up.
- One battle at a time for each account, and the next may begin 5 minutes after the last began. A battle lost with the server, or whose referee failed, does not count. The five minutes are kept in the battle server's memory (`room.fought`), so a restart forgets them.
- In the lobby a closed page's place is free again after 30–40 s; the first place waits 10 minutes, as its phone may be off sending the link.
- Names: 20 characters at most, cleaned of markup and invisible characters again by each page.
- The room locks at Start: the link alone no longer gets anyone in. Closed 10 minutes after the last player leaves: sending the link from a phone suspends the page.
- Limits: 10 new rooms per minute per address, 10 failed joins per minute per address, 200 rooms, 20 commands/s per player, 4 KB per message (256 KB for a snapshot), same-origin sockets only.
- A PIN would only help if the link itself leaks before Start. Add one if that turns out to matter.

## Protocol (JSON over one WebSocket, `/ws`)
| Client → server | |
|---|---|
| `hello {token, seatKey?, build}` | join or return; a different `build` is told to reload |
| `swap {mech}` · `ready` · `start {mission, difficulty}` | lobby; `start` from the leader only: the first player still there |
| `cmd {order}` | one player order |
| `hash {turn, h}` | state hash, every 50 turns |
| `snap {turn, state}` | the leader's battle, every 100 turns |
| `end {turn}` | the leader's battle is over: back to the lobby |

| Server → client | |
|---|---|
| `seat {seatKey}` | this page's private key |
| `room {you, leader, players, owners, phase}` | after any lobby or connection change |
| `begin {seed, mission, difficulty, owners, turn, state, turns}` | everyone builds the same battle; the last three only when rejoining |
| `turn {n, cmds: [{player, order}]}` | every 100 ms, also when empty: this is the clock |
| `error {code}` | `gone`, `full`, `started`, `reload`, `busy` (no room for another duel); `moved`: another window has the seat now; `freed`: the place in the lobby was given up, ask `world` for one; `rest {rest}`: seconds until the next battle may begin |

The page opens `/ws?room=<the room's name in the battle server>`: the door lets in only rooms `world` opened.

Rooms are created with `POST /rooms` → `{token, seatKey}`, or by `world` with `POST /seat {t, token, name, at, duel}` → `{seatKey, duel, seated, rest, code}`: `open` a room, a new key to a `seat`, `ask` whether someone still has one, send the page of someone who signed `out` away, or make them `leave`; `at` is the number of the claim. The door lets neither through; `world` reaches `/seat` over its service binding (`Rooms` in `worker.mjs`).

### Turns
- 1 turn = 6 ticks of `update(1/60)`. A client runs turn `n` only once it has it.
- The server never waits for a slow player. A client that falls behind runs extra ticks per frame until it catches up.
- Order delay ≈ ping + up to 100 ms + one buffered turn: about 150–250 ms at 60 ms ping. The order marker and sound play at once.
- With 2–3 turns in hand it runs at 1.25× until it has one again; otherwise a hiccup's delay would stay.
- Hidden tab: `requestAnimationFrame` stops, so turns are run as messages arrive.

### Rejoin and repair
0. A line is dead after 5 s of silence in battle, 25 s in the lobby (the server sends `beat` every 10 s). Tries after 0.5, 1, 2, 4, then every 8 s, and at once when the browser says it is online. After 2 s a screen says so, with Try now and Leave.
1. The leader's browser sends its state every 10 s. The server keeps the latest, plus every turn since.
2. A returning player gets both and runs forward to now. This works even if everyone dropped out: the battle waits.
3. The same path repairs a hash mismatch: a browser that differs from the leader's loads the leader's state. Each one is logged with mission, seed and turn.

### The server restarts
1. A seat key is signed (HMAC over room, seat, time and callsign; good for 12 h), so a server that forgot the room still knows whose seat it is. The link alone brings nothing back.
   - A key that was replaced, or whose player signed out, stays worthless: the Worker notes each player's latest claim for 12 h and starts the server with them (`COOP_GIVEN`). Players are noted as a keyed hash of the callsign.
2. Each returning browser is sent `recover` and answers `restore` with its copy, run up to its last turn. When all who were there have answered, or after 5 s, the furthest copy goes to everyone and turns go on from it.
3. Later arrivals get their seat back as after any lost connection. An ended battle, or a lobby someone new has joined, takes no copies.
4. The signing key: `server/.coop-key` for `npm run coop`; on Cloudflare the Worker makes it and keeps it in the Durable Object, and passes it as `COOP_KEY`. Lose it and running battles end at the next restart.
5. Changed game files: pages reload, the battle is gone, everyone lands in the same lobby. Update when nobody plays.

### Trust
- After a restart the server takes any seated player's copy of the battle, as it takes the leader's snapshots before one.
- The server stamps `player` on each order; a client cannot set it.
- Every client ignores an order for a mech its sender does not own, an unknown kind, or non-finite numbers, and clamps positions to the map.
- HUD text is written with `innerHTML`, so a snapshot holding `<`, `>`, `&` or a backslash is refused. Objective texts come from the local mission, never the snapshot.
- Cheating is not prevented beyond that: it is a private game among friends against the AI.

## Ultimates
One per mech, in solo and co-op alike, so the playtest bots can check them. 100 s recharge; first ready 30 s into a battle. Needs a working reactor. Enemies have none.

| Mech | Power | Effect | Built on |
|---|---|---|---|
| Hare | **Overwatch** | Sends a drone to a chosen spot for 12 s. It sees over rock, and enemies it sees count as lased. | recon drone, laser designator |
| Bulwark | **Bastion** | Plants for 8 s: cannot walk; it and squadmates within 100 px take half damage. | `damage()` |
| Lancer | **Overcharge** | One beam toward a chosen point: 8× damage, 1.5× range, goes through every unit in line. Rock stops it. Rifle overheats. | `flyThrough`, heat |
| Mortar | **Barrage** | 12 shells over 4 s on a 90 px circle up to 500 px away, after a 1.5 s warning ring. | lobbed shells |

- They combine across players: the Hare's drone marks targets for the Mortar's laser rockets; Bastion covers a push; Barrage and Overcharge can hit friends, and all players see the ring and the aim line.
- Use: `F` or the Power button, then tap the target (Bastion fires at once, when the Bulwark alone is picked). With several mechs picked, `F` again goes to the next ready one. `Esc` cancels.
- Data: one `ULTIMATES` table in `config.js`; numbers above are starting values, to be tuned against `playtest/targets.js`.

## Code changes
| Where | Change |
|---|---|
| `js/orders.js` (new) | `applyOrder(order, player)`: the one place that changes a mech on a player's behalf. Orders carry unit ids and final values (`silent: true`), never "the selection" or "toggle". |
| `js/input.js` | Move, attack, stop and modes build orders. Solo applies them at once; co-op sends them. |
| `js/coop.js` (new) | Socket, lobby, turn queue, hash, snapshot. |
| `js/portable-math.js` (new) | The five functions. Installed over `Math` only when a co-op battle begins, so solo battles do not change. |
| `js/game.js` | Difficulty comes from the battle, not `option('difficulty')`. Ultimates. |
| `js/main.js` | Co-op branch in `gameLoop`: fixed ticks from the turn queue. |
| `js/run.js`, `js/campaign.js`, `js/hud.js` | Menu card, co-op debrief that banks nothing, player colours and ultimate button on cells. |
| `server/` (new) | Go module: `main.go`, `room.go`, `room_test.go`. Also serves `index.html`, `style.css`, `js/`, so page and socket share one origin and one build. |

The cards for co-op and duel appear only on pages stamped by this server, served or exported. The claude.ai copy stays solo.

## Hosting: Cloudflare (`wrangler.jsonc`, `wrangler.world.jsonc`, `server/cloudflare/`)
Two Workers. `world`, at `iron-hunger.online`, is the page: static files, and under `/api/` the accounts and the way into battles (`server/world/`, a D1 database in the EU). `ironfall`, at `battle.iron-hunger.online`, is the co-op server, a Go container behind `gate.mjs` with no address of its own; only `/ws`, `/awake`, `/status` and, over a private service binding, `world` reach it, and its front page (the old workers.dev address too) sends you to the game. Apart, so that a battle never shares an address with an account (ONLINE.md). Both are built from the same commit and deployed together, battles first, so their builds match. The export tells the page where the battles are (`COOP_AT`); under `npm run coop` they share its address.

| Direction | Allowed |
|---|---|
| In | `gate.mjs`: `/ws` for a room `world` opened in the last 7 days and `POST /awake`, both only from the page named in `SITE` (`wrangler.jsonc`), and `/status` with the status password. All else is refused before the container hears of it. Counted per address (IPv6 per /64). And `world`, over its service binding: `open`, `seat`, `ask`, `out`, `leave`. |
| Out | Nothing. `enableInternet: false`, no intercepts; the server only answers. |
| Inside | Distroless Node: the binary, the game and Node for duels; no shell, user 65532, SSH off. It hears callsigns, never an account, an email or a cookie. |
| Size | One container with 1 CPU and 512 MB, never more. Memory is paid for while awake: the plan covers about 50 hours a month, then half a cent an hour. CPU is paid for as used: about 6 hours of a full CPU are covered, then 7 cents an hour; a duel uses perhaps a fifth of one. 100 hours a month: about $1. A flood that keeps the CPU busy all month: about $55. |
| In the page | Content-Security-Policy, made by the Go server and exported as `_headers`: own scripts and fonts only; connects to itself and `battle.` only. |

- `go -C server run . -export ../dist -battles https://battle.iron-hunger.online` writes what Cloudflare serves: the stamped page, `js/`, pictures, `_headers`. Wrangler runs it on every deploy.
- Only who is signed in starts the container: by opening a battle, or by coming back to one after a crash. Visitors playing alone, signed-out ones and made-up links never do.
- One instance (rooms live in memory). A crash or restart keeps battles (see The server restarts); a deploy that changes the game ends them. It sleeps 10 min after the last visit. An open socket does not count as one, so every co-op page calls `/awake` each 4 min; that keeps a running server up and never starts one.
- The Worker's object sleeps and wakes during a battle. It keeps its own note of the image it started, and restarts the container only when a deploy changed it.
- The two-browser tests sign in and play through the real accounts server and the real door, with page and battles on two addresses (`test/browser/apart.js`). Checked in Cloudflare's local runtime with Podman, when both shared one: a two-browser battle plays through the gate; from inside, web, DNS (UDP and TCP) and plain IP connections fail. Not checked on Cloudflare itself.
- `npm run coop` has no gate and no accounts: for your own network only.

### Who is playing
`https://battle.iron-hunger.online/status`, HTTP sign-in: any user name, the status password (`STATUS_PASSWORD`), which only the owner should know. Plain text: players here, battles running, callsigns, mission, minutes. Never a room's link. It does not wake a sleeping server; open it by hand, as frequent reloads would keep a running one up. Under `npm run coop` it is open to your network.

### Deploys
Every pull request and push to `main` runs three isolated Chrome jobs alongside the mission and server checks. `account.js` uses a virtual passkey, a test creator password, local D1 and locally captured email codes. `coop.js` and `duel.js` sign players in with codes captured in memory and play through the local Workers and Go server (`test/browser/apart.js`). Each job has its own runner and needs no production secrets. Set `IRONFALL_CPU_ONLY=1` to match CI’s 1× canvas and 2D fallback. The duel still requires 99% of frames within 100 ms.

Only a push to `main` that passes all three groups reaches the `deploy` job in `.github/workflows/test.yml`. Its live checks stay signed out. To verify that the deployed container starts, open a battle by hand.

Setup, once:
1. Cloudflare: Workers Paid plan ($5 a month; containers need it), two-factor sign-in, a billing alert.
2. Cloudflare → Manage account → Account API tokens → custom token, this account only: Workers Scripts Edit, Containers Edit, Cloudchamber Edit, D1 Edit, Account Settings Read. The deploy makes the accounts' database itself.
3. GitHub environment `production`, usable from `main` only:
   ```sh
   R=nemes1s/ironfall
   echo '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' | gh api -X PUT repos/$R/environments/production --input -
   gh api -X POST repos/$R/environments/production/deployment-branch-policies -f name=main
   gh secret set CLOUDFLARE_ACCOUNT_ID -R $R --env production
   gh secret set CLOUDFLARE_API_TOKEN -R $R --env production
   gh secret set CREATOR_PASSWORD -R $R --env production   # 16+ characters; for making an account while OPEN is "no". Goes to `world` alone
   gh secret set STATUS_PASSWORD -R $R --env production    # 16+ characters, another one; opens /status
   openssl rand -hex 32 | tee /dev/tty | gh secret set EMAIL_KEY -R $R --env production   # prints it: keep it in a password manager. Lost or changed, every email sign-in stops working
   ```
4. Merge to `main`. The first deploy makes the Workers; then give each its address by hand (Worker → Settings → Domains & Routes), so the token needs no rights over the domain: `iron-hunger.online` for `world`, `battle.iron-hunger.online` for `ironfall`. To change the password: set the secret again, then re-run the latest deploy.
5. Email codes: Cloudflare → Compute → Email Service → Email Sending → Onboard Domain → `iron-hunger.online`. Then select the domain → Settings → **Enable email preview** off: it keeps a copy of every mail, address and code, for a week. The deploy neither needs nor checks this, but until it is done no code is sent.

By hand, from the project root (Podman only: first the `export` line in `server/cloudflare/podman.sh`, and `export DOCKER_HOST="unix://$(podman machine inspect --format '{{.ConnectionInfo.PodmanSocket.Path}}')"`): `npx wrangler deploy`. Leave `world` to GitHub: its deploy fills in the database's id.

## Build order
| Step | Done when |
|---|---|
| 1. Orders seam, fixed ticks, portable math | Two headless games with different screens stay identical over all missions; existing suite green |
| 2. Ultimates | A red-first test per power; win-rate bands still met; a mutant for recharge (ownership only exists in co-op: orders.test.js) |
| 3. Go server | `go test -race`: join, lock, seat return, limits, turn order |
| 4. Lobby and co-op play | 2 and 4 headless games through the real server finish a mission in sync, including one dropped and rejoined |
| 5. Real devices, then hosting | iPhone Safari + desktop Chrome finish a mission with no hash mismatch |

## Left out of the first version
Chat, public matchmaking, co-op campaign progress and credits, Contract Run co-op, spectators.

## Duel
Two players, a stock lance each, opposite corners, barrels, nobody else. `js/duel.js` (rules, and what a side may know), `js/duel-client.js` (drawing it), `server/duel.go` + `server/referee.js` (running it).

### Why not lockstep
In lockstep every browser holds the whole battle, so a changed page could see through fog. A duel therefore runs in one place only, the **referee**: a Node process on the server, one per duel, running the game's own scripts. A page gets a report of what its side sees and sends orders. What it was never sent, no cheat can show.

| Question | Choice | Why |
|---|---|---|
| Who simulates? | Node beside the Go server | Same code as solo, so new mechs and weapons need no second version. |
| What is sent? | Lists of allowed fields, 10×/s, only what changed (about 8 KB/s per player) | A new field stays secret until someone lists it. |
| Smoothness | Drawn 0.15 s late, between two reports | An order shows after about 0.2–0.3 s plus ping. |
| Pause | None | The other side would have to wait. |

### What a side is told
| Of the enemy | Told | Never told |
|---|---|---|
| Mech in sight | Place, pose, damage, as drawn | Its order, target, path, cooldowns, module health |
| Mech in the fog | Where it was last seen, for 10 s; that one was lost, by the kill count; a radar square (below) | Its place, that it fired, or which one died |
| Shot | Where it is while in sight, its line | Who fired it, and from where |
| Barrel | As last seen | That it blew up out of sight, also not through routes |
| Sounds, smoke, wrecks | In sight only | |

- Seeing takes sight: unlike in solo, no sensor shows a mech on ground the side does not see, and being hit does not mark the shooter. The one exception is the last four minutes (Rules).
- Radar still reaches into the fog, but gives only a **square** of the map's 8×6 grid with something in it: not where, what or how many. The server works the square out, so no cheat can sharpen it. It shows the moment something is found, then stays as it is for 3 s. It is no target; a Barrage can be aimed at the ground there.
- Radar cuts both ways: Bulwark and Mortar carry it (about 440 px against a mech), and a Hare hears it from about 940 px. Rock blocks both. Silent (`E`) turns it off, at 30 % less speed. Two lances that run straight at each other get about 2.4 s of warning.
- Things are numbered per side in the order that side met them, so gaps in the numbers say nothing.
- The dice are thrown anew each tick from the system's randomness, so nobody can work out the next hit.
- Orders: only the sender's mechs, only targets it knows, 10 a second. The Go server rewrites each as one line, so none can pose as the other seat's.
- The referee gets no environment: the signing key stays out of the process that reads players' input.
- Public to both: the ground and where barrels stood at the start (from the seed), names, who is connected.
- Not prevented: a script that clicks well, or two people sharing what they see.

### Rules
- Ends when a lance is destroyed or can neither walk nor shoot, when someone leaves, or after 60 s without them. At 8 minutes every mech shows on the map; at 12 the lance with more left wins.
- A reload or lost line: the page gets its whole view again. A server restart ends the duel and brings both back to its lobby: only the referee had the battle, and a player's copy could not be trusted.
- Two duels at once on Cloudflare (`-duels 2`), 6 under `npm run coop`; then Start says there is no room. A referee silent for 10 s is stopped.

### Protocol
Rooms, seats and signs of life as in co-op. Also: `duel` (first player: make this room a duel), `begin {duel, seed}`, `view {v, fx}` (changes to the view, and effects seen), `over {result, reason, mine, theirs, time}`. `swap`, `snap`, `hash` and `end` do nothing here.

### Measured (2026-12-29)
| Check | Result |
|---|---|
| Referee, this Mac | Ready in 0.14 s, 76 MB at first and at most 136 MB over a full 12 minutes, 10–40 ms of CPU per second of battle |
| Two duels in the container, 1/4 CPU | Pauses up to 0.7 s, once 1.3 s and slower than real time |
| Same, 1/2 CPU | Real time, longest gap between reports 0.15 s |
| Same, 1 CPU and 512 MB (what runs on Cloudflare) | Real time, longest gap 0.11 s; about 100 MB in use |

Not measured: Cloudflare's own CPUs, which are likely slower. If duels stutter there, raise `instance` in `worker.mjs`.

### Later
- Drone depots: a neutral unit whose `team` changes on capture. Rules in `judgeDuel`; its drones already hide in fog like any other.
- Own fits instead of stock lances, 2 against 2, spectators (they would need a delay).
