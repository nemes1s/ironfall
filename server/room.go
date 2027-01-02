package main

import (
	"encoding/json"
	"fmt"
	"log"
	"math"
	"math/rand/v2"
	"strings"
	"sync"
	"time"
	"unicode"
)

// A room is one shared battle, or the lobby before it. Every browser runs the same battle;
// the room only decides which orders fall into which turn, and keeps the last snapshot of the
// battle plus the turns since, which is all a returning player needs. A duel is different: duel.go.

const (
	seats      = 4
	mechs      = 4
	snapEvery  = 100 // turns between snapshots, taken by the leader's browser (js/coop.js)
	maxBacklog = 3000
	keepHashes = 40
	ordersPerS = 20
	maxName    = 20 // a callsign has up to 18; also in js/coop.js
)

// Variables so the tests don't have to wait.
var (
	turnTime    = 100 * time.Millisecond
	handOver    = 15 * time.Second // an absent player's mechs then pass to the others
	lobbyHold   = 30 * time.Second // a closed page's place in the lobby is then free; a reload is quicker
	roomTTL     = 10 * time.Minute // long enough to go and paste the link somewhere
	resyncPause = 5 * time.Second
	regroup     = 5 * time.Second // after a restart: time for everyone's browser to come back with its copy
	battlePause = 5 * time.Minute // from the start of an account's battle to that of its next
)

// message is every message in both directions; unused fields stay out of the JSON.
type message struct {
	T string `json:"t"`

	Token   string `json:"token,omitempty"`
	SeatKey string `json:"seatKey,omitempty"`
	Build   string `json:"build,omitempty"`
	Code    string `json:"code,omitempty"`
	Name    string `json:"name,omitempty"`

	You     *int     `json:"you,omitempty"`
	Leader  *int     `json:"leader,omitempty"`
	Players []status `json:"players,omitempty"`
	Owners  []int    `json:"owners,omitempty"`
	Home    []int    `json:"home,omitempty"`
	Phase   string   `json:"phase,omitempty"`

	Mech       int    `json:"mech,omitempty"`
	Mission    int    `json:"mission,omitempty"`
	Difficulty string `json:"difficulty,omitempty"`
	Seed       int    `json:"seed,omitempty"`

	Order json.RawMessage `json:"order,omitempty"`
	N     int             `json:"n,omitempty"`
	Cmds  []command       `json:"cmds,omitempty"`
	Turn  int             `json:"turn,omitempty"`
	Hash  string          `json:"h,omitempty"`
	State string          `json:"state,omitempty"`
	Turns []turn          `json:"turns,omitempty"`

	Duel   bool `json:"duel,omitempty"`
	Seated bool `json:"seated,omitempty"`
	Rest   int  `json:"rest,omitempty"` // seconds until the next battle may begin

	At int64 `json:"at,omitempty"` // which claim of this player to a seat: the time, in milliseconds
}
type command struct {
	Player int             `json:"player"` // -1: the server itself
	Order  json.RawMessage `json:"order"`
}
type turn struct {
	N    int       `json:"n"`
	Cmds []command `json:"cmds,omitempty"`
}
type status struct {
	Seat  int    `json:"seat"`
	Here  bool   `json:"here"`
	Ready bool   `json:"ready"`
	Name  string `json:"name,omitempty"`
}

// cleanName keeps what can be seen and can't be markup: every page writes the others' names into its HTML.
func cleanName(s string) string {
	s = strings.Map(func(c rune) rune {
		if !unicode.IsPrint(c) || strings.ContainsRune("<>&\"'`\\", c) {
			return -1
		}
		return c
	}, s)
	r := []rune(strings.Join(strings.Fields(s), " "))
	return strings.TrimSpace(string(r[:min(len(r), maxName)]))
}

func encode(m message) []byte {
	b, err := json.Marshal(m)
	if err != nil {
		panic(err) // orders are checked JSON by the time they get here
	}
	return b
}

type client struct {
	out    chan []byte
	drop   func()
	seat   int
	budget float64 // orders it may still send
	filled time.Time
	synced time.Time
}

// send never blocks: a page too far behind to take its messages is dropped, and syncs on return.
func (c *client) send(b []byte) {
	select {
	case c.out <- b:
	default:
		c.drop()
	}
}

type player struct {
	key    string
	name   string
	client *client // nil while away
	left   time.Time
	ready  bool
	asked  bool // has answered `recover`
}

type room struct {
	mu      sync.Mutex
	players [seats]*player
	owners  []int // whose each mech is now, by seat
	home    []int // whose each mech was when the battle began
	emptyAt time.Time
	newKey  func(seat int, name string, at int64) string

	accounts bool                 // opened by the page's own server: it alone gives seats (seatForAccount)
	fought   map[string]time.Time // callsign -> when its last battle here began

	duel    bool // for two, one lance each
	duels   *duels
	referee *referee // while a duel is on

	revived    bool     // from before a restart: may still be given its battle back
	recovering bool     // waiting for the browsers' copies
	best       *message // the furthest one so far

	battle   bool
	stop     chan struct{}
	begin    message
	turn     int
	pending  []command
	backlog  []turn // since the snapshot
	snap     string
	snapTurn int
	hashes   map[int]map[int]string // turn -> seat -> hash
}

// deal shares the mechs out: with two players Hare + Lancer / Bulwark + Mortar.
func (r *room) deal() {
	var in []int
	for i, p := range r.players {
		if p != nil {
			in = append(in, i)
		}
	}
	if len(in) == 0 {
		return
	}
	r.owners = make([]int, mechs)
	for m := range r.owners {
		r.owners[m] = in[m%len(in)]
	}
	if len(in) == 3 { // the first of them has two
		r.owners = []int{in[0], in[1], in[0], in[2]}
	}
}

// leader is the first player here: the one who may start, and whose browser is taken as right.
func (r *room) leader() int {
	for i, p := range r.players {
		if p != nil && p.client != nil {
			return i
		}
	}
	return -1
}

// places are the seats that can be taken.
func (r *room) places() []*player {
	if r.duel {
		return r.players[:duelSeats]
	}
	return r.players[:]
}

func (r *room) broadcast(m message) {
	b := encode(m)
	for _, p := range r.players {
		if p != nil && p.client != nil {
			p.client.send(b)
		}
	}
}

func (r *room) announce() {
	leader, phase := r.leader(), "lobby"
	if r.battle {
		phase = "battle"
	} else if r.recovering {
		phase = "recover"
	}
	m := message{T: "room", Leader: &leader, Owners: r.owners, Phase: phase, Duel: r.duel}
	for i, p := range r.players {
		if p != nil {
			m.Players = append(m.Players, status{i, p.client != nil, p.ready, p.name})
		}
	}
	for i, p := range r.players {
		if p != nil && p.client != nil {
			seat := i
			m.You = &seat
			p.client.send(encode(m))
		}
	}
}

// place finds a seat in the lobby for someone new, or says why there is none.
func (r *room) place() (seat int, code string) {
	if r.battle {
		return -1, "started"
	}
	if r.recovering {
		return -1, "later"
	}
	r.revived = false // someone new gets a seat: the old battle no longer fits
	away := -1
	for i, p := range r.places() {
		if p == nil {
			return i, ""
		}
		if p.client == nil {
			away = i
		}
	}
	if away < 0 {
		return -1, "full"
	}
	return away, "" // full, but someone in it has gone
}

// called is the seat of the account with this callsign, or -1.
func (r *room) called(name string) int {
	for i, p := range r.players {
		if p != nil && name != "" && p.name == name {
			return i
		}
	}
	return -1
}

// rest is how long an account's next battle has to wait. Without accounts nobody has to.
func (r *room) rest(name string) time.Duration {
	return max(0, battlePause-time.Since(r.fought[name]))
}

// begun notes when the battle of those in the room began.
func (r *room) begun(at time.Time) {
	for _, p := range r.players {
		if p != nil && p.name != "" {
			r.fought[p.name] = at
		}
	}
}

// account says how an account stands in this room. Unless it only asks it gets its seat, or a free one, with a new
// key: a page that had it is sent away, and its key no longer works. Who is `out` gets no new seat, and nobody
// hears the key.
func (r *room) account(ask message) message {
	r.mu.Lock()
	defer r.mu.Unlock()
	name, seat := ask.Name, r.called(ask.Name)
	said := message{T: "seat", Duel: r.duel, Seated: seat >= 0, Rest: int(math.Ceil(r.rest(name).Seconds()))}
	if ask.T == "ask" || ask.T == "out" && seat < 0 {
		return said
	}
	if seat < 0 {
		if seat, said.Code = r.place(); said.Code != "" {
			return said
		}
		r.players[seat] = &player{name: name}
		r.deal()
	}
	p := r.players[seat]
	if ask.T == "out" {
		p.sendAway("freed")
	} else {
		p.sendAway("moved")
	}
	p.key = r.newKey(seat, name, ask.At)
	r.away(seat) // until the page that asked is here
	if ask.T != "out" {
		said.SeatKey = p.key
	}
	return said
}

// drop gives up the seat of an account that has gone to another room, or is gone altogether.
func (r *room) drop(name, code string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if seat := r.called(name); seat >= 0 {
		r.players[seat].sendAway(code)
		r.quit(seat)
	}
}

// sendAway tells the page in this seat that it has it no longer: another one does (`moved`), or it is to ask for
// it again (`freed`).
func (p *player) sendAway(code string) {
	if p.client != nil {
		p.client.send(encode(message{T: "error", Code: code}))
		time.AfterFunc(time.Second, p.client.drop)
	}
}

// join seats a page: its own seat if it holds the key, else a free one while in the lobby, if anyone with
// the link may have one. `signed` and `name` are what its key says, if we made it. Returns why not, or "".
func (r *room) join(c *client, key string, signed int, name string) string {
	r.mu.Lock()
	defer r.mu.Unlock()
	seat := -1
	for i, p := range r.players {
		if p != nil && key != "" && p.key == key {
			seat = i
		}
	}
	if seat < 0 && r.revived && signed >= 0 { // a player from before the restart
		if p := r.players[signed]; p != nil && p.key == "" || p == nil && !r.battle {
			seat = signed
			r.players[seat] = &player{key: key, name: name}
			if !r.battle {
				r.deal()
			}
		}
	}
	if seat < 0 && r.accounts {
		if r.called(name) >= 0 {
			return "moved"
		}
		if !r.battle && !r.recovering {
			return "freed" // and by now the player may have a battle elsewhere: back to who gives the seats
		}
	}
	if seat < 0 {
		var code string
		if seat, code = r.place(); code != "" {
			return code
		}
		r.players[seat] = &player{key: r.newKey(seat, "", time.Now().UnixMilli())}
		r.deal()
	}
	p := r.players[seat]
	p.sendAway("moved") // the same seat opened again: the newer page has it
	p.client, c.seat, c.budget, c.filled = c, seat, ordersPerS, time.Now()
	c.send(encode(message{T: "seat", SeatKey: p.key}))
	if r.revived && !r.battle {
		c.send(encode(message{T: "recover"})) // before the room is told, so the page still knows who was in it
	}
	r.announce()
	if r.referee != nil {
		r.referee.here(seat, true)
	} else if r.battle {
		for m, owner := range r.home { // its own mechs come back
			if owner == seat {
				r.owners[m] = seat
			}
		}
		r.sync(c)
		r.ownersOrder()
		r.announce()
	}
	return ""
}

func (r *room) leave(c *client) {
	r.mu.Lock()
	defer r.mu.Unlock()
	p := r.players[c.seat]
	if p == nil || p.client != c {
		return // its seat was taken over
	}
	r.away(c.seat)
}

// away notes that nobody sits in this seat now.
func (r *room) away(seat int) {
	p := r.players[seat]
	p.client, p.left, p.ready = nil, time.Now(), false
	if r.referee != nil {
		r.referee.here(seat, false)
	}
	if r.leader() < 0 {
		r.emptyAt = time.Now()
	}
	r.announce()
}

// tidy frees the lobby places of pages that were closed. The first place, the leader's, waits as long
// as the room does: on a phone, going to send the link suspends the page.
func (r *room) tidy(now time.Time) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.referee != nil && now.Sub(r.referee.heard) > deafAfter {
		r.referee.kill()
	}
	if r.battle || r.recovering {
		return
	}
	freed := false
	for i, p := range r.players {
		hold := lobbyHold
		if i == 0 {
			hold = roomTTL
		}
		if p != nil && p.client == nil && now.Sub(p.left) > hold {
			r.players[i], freed = nil, true
		}
	}
	if freed {
		r.deal()
		r.announce()
	}
}

// quit gives the seat up for good. In a battle the next turn hands its mechs over; a duel is lost.
func (r *room) quit(seat int) {
	r.players[seat] = nil
	if r.referee != nil {
		r.referee.tell(news{Seat: seat, Quit: true})
	}
	if r.leader() < 0 {
		r.emptyAt = time.Now()
	}
	if !r.battle {
		r.deal()
	}
	r.announce()
}

// receive handles one message; false hangs up.
func (r *room) receive(c *client, m message) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	p := r.players[c.seat]
	if p == nil || p.client != c {
		return false
	}
	now := time.Now()
	c.budget = min(2*ordersPerS, c.budget+now.Sub(c.filled).Seconds()*ordersPerS)
	c.filled = now
	if c.budget < 1 {
		return true // too many at once: dropped
	}
	c.budget--

	if r.duel { // no browser has a say in how it goes
		switch m.T {
		case "swap", "snap", "hash", "end":
			return true
		}
	}
	switch m.T {
	case "duel": // from the page that opened the room; there is no way back
		if !r.battle && !r.recovering && c.seat == r.leader() && r.players[2] == nil && r.players[3] == nil {
			r.duel = true
			r.announce()
		}
	case "restore":
		r.restore(p, m)
	case "swap": // takes that mech, for one of its own
		if r.battle || m.Mech < 0 || m.Mech >= mechs || r.owners[m.Mech] == c.seat {
			break
		}
		for i, owner := range r.owners {
			if owner == c.seat {
				r.owners[i], r.owners[m.Mech] = r.owners[m.Mech], c.seat
				break
			}
		}
		r.announce()
	case "ready":
		if !r.battle {
			p.ready = !p.ready
			r.announce()
		}
	case "start":
		r.start(c, m)
	case "cmd":
		if len(m.Order) == 0 || m.Order[0] != '{' {
			break
		}
		if r.referee != nil {
			c.budget -= orderCost - 1
			r.referee.tell(news{Seat: c.seat, Order: m.Order})
		} else if r.battle {
			r.pending = append(r.pending, command{c.seat, m.Order})
		}
	case "snap":
		if r.battle && c.seat == r.leader() && m.Turn > r.snapTurn && m.Turn <= r.turn && m.State != "" {
			r.snap, r.backlog, r.snapTurn = m.State, r.backlog[m.Turn-r.snapTurn:], m.Turn
		}
	case "leave":
		r.quit(c.seat)
		return false
	case "hash":
		r.compare(m.Turn, c, m.Hash)
	case "end": // the leader's battle is over: back to the lobby, where the link works again
		if r.battle && c.seat == r.leader() && m.Turn > 0 && m.Turn <= r.turn {
			r.finish()
			r.announce()
		}
	}
	return true
}

var difficulties = map[string]bool{"easy": true, "normal": true, "hard": true}

func (r *room) start(c *client, m message) {
	here := 0
	for i, p := range r.players {
		if p == nil || p.client == nil {
			continue
		}
		here++
		if i != c.seat && !p.ready {
			return
		}
	}
	if r.battle || r.recovering || c.seat != r.leader() || here < 2 || m.Mission < 0 || m.Mission > 99 || !difficulties[m.Difficulty] {
		return
	}
	var wait time.Duration
	for _, p := range r.players {
		if p != nil && p.client != nil {
			wait = max(wait, r.rest(p.name))
		}
	}
	if wait > 0 {
		c.send(encode(message{T: "error", Code: "rest", Rest: int(math.Ceil(wait.Seconds()))}))
		return
	}
	if r.duel {
		r.startDuel(c)
		return
	}
	gone := false
	for i, p := range r.players {
		if p != nil && p.client == nil {
			r.players[i], gone = nil, true
		}
	}
	if gone {
		r.deal()
	}
	r.battle, r.stop, r.turn, r.snapTurn = true, make(chan struct{}), 0, 0
	r.pending, r.backlog, r.snap, r.hashes = nil, nil, "", map[int]map[int]string{}
	r.home, r.revived = append([]int(nil), r.owners...), false
	r.begin = message{T: "begin", Seed: 1 + rand.IntN(2147483645), Mission: m.Mission, Difficulty: m.Difficulty, Owners: r.home}
	for _, p := range r.players {
		if p != nil {
			p.ready = false
		}
	}
	r.begun(time.Now())
	r.announce()
	r.broadcast(r.begin)
	go r.clock(r.stop)
}

// ---- After a restart ------------------------------------------------------------------------
// The room is gone but every browser holds the battle. Each sends its copy; the furthest one wins,
// the way a leader's snapshot does for someone who dropped out.

func (r *room) revive() {
	r.revived, r.recovering = true, true
	time.AfterFunc(regroup, func() {
		r.mu.Lock()
		defer r.mu.Unlock()
		r.settle()
	})
}

func (r *room) restore(p *player, m message) {
	if r.battle || !r.revived {
		return
	}
	p.asked = true
	r.duel = r.duel || m.Duel && r.players[2] == nil && r.players[3] == nil // its battle is gone: the referee had the only copy
	if !r.duel && m.fits() && (r.best == nil || m.Turn > r.best.Turn) {
		r.best = &m
	}
	for _, q := range m.Players { // whoever was there a moment ago is still on the way
		if q.Here && q.Seat >= 0 && q.Seat < seats && (r.players[q.Seat] == nil || !r.players[q.Seat].asked) && r.recovering {
			return
		}
	}
	r.recovering = true
	r.settle()
}

// fits checks a browser's copy as far as the server can; the browsers check the battle itself.
func (m message) fits() bool {
	seated := func(owners []int) bool {
		if len(owners) != mechs {
			return false
		}
		for _, seat := range owners {
			if seat < 0 || seat >= seats {
				return false
			}
		}
		return true
	}
	return m.State != "" && m.Turn >= 0 && m.Turn < 1<<30 && m.Seed > 0 && m.Seed < 1<<31 && m.Mission >= 0 && m.Mission <= 99 &&
		difficulties[m.Difficulty] && seated(m.Owners) && seated(m.Home)
}

// settle ends the wait: on with the furthest copy, or into the lobby if nobody has one.
func (r *room) settle() {
	if !r.recovering {
		return
	}
	r.recovering = false
	b := r.best
	if b == nil {
		r.announce()
		return
	}
	r.best, r.revived, r.home, r.owners = nil, true, b.Home, append([]int(nil), b.Owners...)
	r.begin = message{T: "begin", Seed: b.Seed, Mission: b.Mission, Difficulty: b.Difficulty, Owners: r.home}
	r.battle, r.stop, r.turn, r.snapTurn, r.snap = true, make(chan struct{}), b.Turn, b.Turn, b.State
	r.pending, r.backlog, r.hashes = nil, nil, map[int]map[int]string{}
	for _, q := range b.Players { // not back yet: a seat like any lost connection's. Who left for good is not listed
		if q.Seat >= 0 && q.Seat < seats && r.players[q.Seat] == nil {
			r.players[q.Seat] = &player{name: cleanName(q.Name), left: time.Now()}
		}
	}
	r.begun(time.Now().Add(-time.Duration(b.Turn) * turnTime))
	for m, seat := range r.home {
		if p := r.players[seat]; p != nil && p.client != nil {
			r.owners[m] = seat
		}
	}
	r.announce()
	for _, p := range r.players {
		if p != nil && p.client != nil {
			r.sync(p.client)
		}
	}
	r.ownersOrder()
	log.Printf("battle restored: mission %d seed %d turn %d", b.Mission, b.Seed, b.Turn)
	go r.clock(r.stop)
}

func (r *room) finish() {
	if r.battle {
		r.battle, r.revived = false, false
		if r.referee != nil {
			r.referee.kill()
			r.referee = nil
			return
		}
		close(r.stop)
		r.snap, r.backlog, r.hashes = "", nil, nil
	}
}

func (r *room) close() {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.finish()
}

// describe is the room's line on the status page, with how many are here and whether they fight.
func (r *room) describe() (here int, battle bool, row string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	var names []string
	for i, p := range r.players {
		if p == nil {
			continue
		}
		name := p.name
		if name == "" {
			name = fmt.Sprintf("Player %d", i+1)
		}
		if p.client == nil {
			name += " (away)"
		} else {
			here++
		}
		names = append(names, name)
	}
	row = "Lobby"
	if r.referee != nil {
		row = fmt.Sprintf("Duel, %d min", int(time.Since(r.referee.began).Minutes()))
	} else if r.battle {
		row = fmt.Sprintf("Battle, mission %d, %s, %d min", r.begin.Mission+1, r.begin.Difficulty, int((time.Duration(r.turn) * turnTime).Minutes()))
	}
	return here, r.battle, row + ": " + strings.Join(names, ", ")
}

func (r *room) abandoned(now time.Time) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.leader() < 0 && now.Sub(r.emptyAt) > roomTTL
}

func (r *room) clock(stop chan struct{}) {
	t := time.NewTicker(turnTime)
	defer t.Stop()
	for {
		select {
		case <-stop:
			return
		case <-t.C:
			r.mu.Lock()
			if r.battle && r.stop == stop {
				r.nextTurn(time.Now())
			}
			r.mu.Unlock()
		}
	}
}

// nextTurn closes the orders in and sends them out. The battle waits while nobody is here.
func (r *room) nextTurn(now time.Time) {
	leader := r.leader()
	if leader < 0 {
		return
	}
	if n := len(r.backlog); n >= maxBacklog && n%1000 == 0 { // its browser stopped sending snapshots: next one's turn
		r.players[leader].client.drop()
	}
	for i, p := range r.players {
		if p == nil || p.client == nil && now.Sub(p.left) > handOver {
			r.handOver(i)
		}
	}
	r.turn++
	t := turn{r.turn, r.pending}
	r.pending = nil
	r.backlog = append(r.backlog, t)
	r.broadcast(message{T: "turn", N: t.N, Cmds: t.Cmds})
}

func (r *room) handOver(seat int) {
	moved := false
	for m, owner := range r.owners {
		if owner != seat {
			continue
		}
		best, fewest := -1, mechs+1
		for i, p := range r.players {
			if p == nil || p.client == nil {
				continue
			}
			n := 0
			for _, o := range r.owners {
				if o == i {
					n++
				}
			}
			if n < fewest {
				best, fewest = i, n
			}
		}
		if best >= 0 {
			r.owners[m], moved = best, true
		}
	}
	if moved {
		r.ownersOrder()
		r.announce()
	}
}

// ownersOrder puts a change of hands into the battle itself, so it lands on the same turn everywhere.
func (r *room) ownersOrder() {
	b, _ := json.Marshal(map[string]any{"kind": "owners", "owners": r.owners})
	r.pending = append(r.pending, command{-1, b})
}

// sync sends the whole battle: how it began, the last snapshot, and every turn since.
func (r *room) sync(c *client) {
	m := r.begin
	m.Turn, m.State, m.Turns = r.snapTurn, r.snap, r.backlog
	c.synced = time.Now()
	c.send(encode(m))
}

// compare checks a page's battle against the leader's; one that differs gets the leader's.
func (r *room) compare(turn int, c *client, hash string) {
	if !r.battle || turn <= 0 || turn > r.turn || turn < r.turn-10*snapEvery || len(hash) > 32 {
		return
	}
	if r.hashes[turn] == nil {
		if len(r.hashes) >= keepHashes {
			oldest := turn
			for t := range r.hashes {
				oldest = min(oldest, t)
			}
			delete(r.hashes, oldest)
		}
		r.hashes[turn] = map[int]string{}
	}
	r.hashes[turn][c.seat] = hash
	leader := r.leader()
	want, ok := r.hashes[turn][leader]
	if !ok {
		return
	}
	for seat, h := range r.hashes[turn] {
		p := r.players[seat]
		if h == want || p == nil || p.client == nil || time.Since(p.client.synced) < resyncPause {
			continue
		}
		log.Printf("out of sync: mission %d seed %d turn %d seat %d", r.begin.Mission, r.begin.Seed, turn, seat)
		r.sync(p.client)
	}
}
