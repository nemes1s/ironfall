package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestMain(m *testing.M) {
	turnTime, handOver, resyncPause = 5*time.Millisecond, 100*time.Millisecond, 50*time.Millisecond
	os.Exit(m.Run())
}

func serve(t *testing.T) (*server, string) {
	t.Helper()
	dir := t.TempDir()
	os.Mkdir(filepath.Join(dir, "js"), 0o755)
	for name, body := range map[string]string{"index.html": "<html><head></head></html>", "style.css": "a{}", "js/main.js": "1", "secret.txt": "no"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	s, err := newServer(dir, "", []byte("a signing key for the tests, 32+ bytes"))
	if err != nil {
		t.Fatal(err)
	}
	web := httptest.NewServer(s.handler())
	t.Cleanup(web.Close)
	return s, web.URL
}

type page struct {
	t    *testing.T
	conn *websocket.Conn
	key  string
}

func (p *page) send(m message) {
	p.t.Helper()
	if err := p.conn.Write(context.Background(), websocket.MessageText, encode(m)); err != nil {
		p.t.Fatal(err)
	}
}

// until reads on to the first message that passes.
func (p *page) until(what string, ok func(message) bool) message {
	p.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	for {
		_, data, err := p.conn.Read(ctx)
		if err != nil {
			p.t.Fatalf("waiting for %s: %v", what, err)
		}
		var m message
		if err := json.Unmarshal(data, &m); err != nil {
			p.t.Fatal(err)
		}
		if ok(m) {
			return m
		}
	}
}
func (p *page) kind(kind string) message {
	p.t.Helper()
	return p.until(kind, func(m message) bool { return m.T == kind })
}

func open(t *testing.T, s *server, url, token, key string) *page {
	t.Helper()
	conn, _, err := websocket.Dial(context.Background(), strings.Replace(url, "http", "ws", 1)+"/ws", nil)
	if err != nil {
		t.Fatal(err)
	}
	conn.SetReadLimit(1 << 20)
	t.Cleanup(func() { conn.CloseNow() })
	p := &page{t: t, conn: conn}
	p.send(message{T: "hello", Token: token, SeatKey: key, Build: s.build})
	return p
}
func join(t *testing.T, s *server, url, token, key string) *page {
	t.Helper()
	p := open(t, s, url, token, key)
	p.key = p.kind("seat").SeatKey
	return p
}
func create(t *testing.T, url string) (token, key string) {
	t.Helper()
	res, err := http.Post(url+"/rooms", "", nil)
	if err != nil || res.StatusCode != 200 {
		t.Fatal(err, res)
	}
	defer res.Body.Close()
	var got struct{ Token, SeatKey string }
	json.NewDecoder(res.Body).Decode(&got)
	return got.Token, got.SeatKey
}

func battle(t *testing.T, n int) (*server, string, string, []*page) {
	t.Helper()
	s, url := serve(t)
	token, key := create(t, url)
	pages := []*page{join(t, s, url, token, key)}
	for len(pages) < n {
		p := join(t, s, url, token, "")
		p.send(message{T: "ready"})
		pages = append(pages, p)
	}
	pages[0].until("everyone ready", func(m message) bool {
		ready := 0
		for _, p := range m.Players {
			if p.Ready {
				ready++
			}
		}
		return ready == n-1
	})
	pages[0].send(message{T: "start", Mission: 1, Difficulty: "hard"})
	for _, p := range pages {
		if b := p.kind("begin"); b.Seed <= 0 || b.Mission != 1 || b.Difficulty != "hard" || len(b.Owners) != 4 {
			t.Fatalf("begin %+v", b)
		}
	}
	return s, url, token, pages
}

func TestLinkCannotBeGuessed(t *testing.T) {
	s, url := serve(t)
	a, keyA := create(t, url)
	b, _ := create(t, url)
	if a == b || len(a) != 22 || a == keyA {
		t.Fatalf("tokens %q %q, key %q", a, b, keyA)
	}
	if m := open(t, s, url, "wrong", "").kind("error"); m.Code != "gone" {
		t.Fatal(m)
	}
	for i := 0; i < failsPerMin; i++ {
		open(t, s, url, "wrong", "").kind("error")
	}
	if m := open(t, s, url, a, "").kind("error"); m.Code != "gone" {
		t.Fatal("still answering after too many wrong links")
	}
}

func TestRoomCreationIsLimited(t *testing.T) {
	_, url := serve(t)
	for i := 0; i < createsPerMin; i++ {
		create(t, url)
	}
	res, err := http.Post(url+"/rooms", "", nil)
	if err != nil || res.StatusCode != http.StatusTooManyRequests {
		t.Fatal(err, res.StatusCode)
	}
}

func TestMechsAreSharedOut(t *testing.T) {
	for n, want := range map[int][]int{2: {0, 1, 0, 1}, 3: {0, 1, 0, 2}, 4: {0, 1, 2, 3}} {
		r := &room{players: [seats]*player{{}}}
		for i := 1; i < n; i++ {
			r.players[i] = &player{}
		}
		r.deal()
		for m := range want {
			if r.owners[m] != want[m] {
				t.Errorf("%d players: %v, want %v", n, r.owners, want)
				break
			}
		}
	}
}

func TestSwapKeepsEveryonesCount(t *testing.T) {
	s, url := serve(t)
	token, key := create(t, url)
	a, b := join(t, s, url, token, key), join(t, s, url, token, "")
	a.until("two players", func(m message) bool { return len(m.Players) == 2 })
	b.send(message{T: "swap", Mech: 2})
	got := a.until("swap", func(m message) bool { return m.T == "room" && m.Owners[2] == 1 }).Owners
	if n := got[0] + got[1] + got[2] + got[3]; n != 2 {
		t.Fatalf("owners %v", got)
	}
}

func TestStartNeedsLeaderAndEveryoneReady(t *testing.T) {
	s, url := serve(t)
	token, key := create(t, url)
	a, b := join(t, s, url, token, key), join(t, s, url, token, "")
	a.send(message{T: "start", Difficulty: "easy"}) // b is not ready
	b.send(message{T: "start", Difficulty: "easy"}) // b does not lead
	b.send(message{T: "ready"})
	m := a.until("ready", func(m message) bool { return len(m.Players) == 2 && m.Players[1].Ready })
	if m.Phase != "lobby" {
		t.Fatal("started too early")
	}
	a.send(message{T: "start", Difficulty: "nightmare"})
	a.send(message{T: "start", Difficulty: "easy"})
	if b := b.kind("begin"); b.Difficulty != "easy" {
		t.Fatal(b)
	}
}

func TestEveryoneGetsTheSameTurnsAndSendersCannotBeFaked(t *testing.T) {
	_, _, _, pages := battle(t, 4)
	for i, p := range pages {
		p.send(message{T: "cmd", Order: json.RawMessage(`{"kind":"stop","player":0,"ids":[` + string(rune('0'+i)) + `]}`)})
	}
	var logs []string
	for _, p := range pages {
		got, last, log := 0, 0, ""
		for got < 4 {
			m := p.kind("turn")
			if m.N != last+1 {
				t.Fatalf("turn %d after %d", m.N, last)
			}
			last = m.N
			for _, c := range m.Cmds {
				got++
				if want := `"ids":[` + string(rune('0'+c.Player)) + `]`; !strings.Contains(string(c.Order), want) {
					t.Fatalf("player %d is credited with %s", c.Player, c.Order)
				}
				log += string(encode(message{T: "x", N: m.N, Cmds: []command{c}}))
			}
		}
		logs = append(logs, log)
	}
	for _, l := range logs {
		if l != logs[0] {
			t.Fatalf("orders differ:\n%s\n%s", l, logs[0])
		}
	}
}

func TestStartedRoomIsLockedButSeatsReturn(t *testing.T) {
	s, url, token, pages := battle(t, 2)
	if m := open(t, s, url, token, "").kind("error"); m.Code != "started" {
		t.Fatal(m)
	}
	a, b := pages[0], pages[1]
	a.until("turn 100", func(m message) bool { return m.N >= 100 })
	a.send(message{T: "snap", Turn: 100, State: "leader"})
	b.send(message{T: "snap", Turn: 101, State: "not the leader"})
	time.Sleep(50 * time.Millisecond)
	b.conn.CloseNow()
	// Its mechs pass on, inside a turn.
	a.until("handover", func(m message) bool {
		return len(m.Cmds) > 0 && m.Cmds[0].Player == -1 && strings.Contains(string(m.Cmds[0].Order), "[0,0,0,0]")
	})
	back := join(t, s, url, token, b.key)
	m := back.kind("begin")
	if m.State != "leader" || m.Turn != 100 || len(m.Turns) == 0 || m.Turns[0].N != 101 {
		t.Fatalf("sync: state %q turn %d, %d turns", m.State, m.Turn, len(m.Turns))
	}
	next := back.kind("turn")
	if last := m.Turns[len(m.Turns)-1].N; next.N != last+1 {
		t.Fatalf("live turn %d after synced %d", next.N, last)
	}
	a.until("mechs back", func(m message) bool {
		return len(m.Cmds) > 0 && strings.Contains(string(m.Cmds[0].Order), "[0,1,0,1]")
	})
}

func TestLeavingHandsTheMechsOverAtOnceAndGivesUpTheSeat(t *testing.T) {
	handOver = time.Hour // only a lost connection waits
	defer func() { handOver = 100 * time.Millisecond }()
	s, url, token, pages := battle(t, 2)
	pages[1].send(message{T: "leave"})
	pages[0].until("handover", func(m message) bool {
		return len(m.Cmds) > 0 && strings.Contains(string(m.Cmds[0].Order), "[0,0,0,0]")
	})
	if m := open(t, s, url, token, pages[1].key).kind("error"); m.Code != "started" {
		t.Fatal(m)
	}
	// Whoever is left when the last one here leaves for good finds the mechs waiting.
	s, url, token, pages = battle(t, 3)
	pages[2].conn.CloseNow()
	pages[0].until("one away", func(m message) bool { return m.T == "room" && len(m.Players) == 3 && !m.Players[2].Here })
	pages[0].send(message{T: "leave"})
	pages[1].send(message{T: "leave"})
	time.Sleep(50 * time.Millisecond)
	join(t, s, url, token, pages[2].key).until("all mechs", func(m message) bool {
		return strings.Contains(string(encode(m)), `"kind":"owners","owners":[2,2,2,2]`)
	})
}

func TestAClosedPageDoesNotKeepItsPlaceInTheLobby(t *testing.T) {
	s, url := serve(t)
	token, key := create(t, url)
	a := join(t, s, url, token, key)
	b := join(t, s, url, token, "")
	b.conn.CloseNow()
	a.until("b away", func(m message) bool { return m.T == "room" && len(m.Players) == 2 && !m.Players[1].Here })
	s.sweep(time.Now()) // may be reloading: not yet
	s.sweep(time.Now().Add(lobbyHold + time.Second))
	if m := a.until("alone", func(m message) bool { return m.T == "room" && len(m.Players) == 1 }); m.Owners[1] != 0 {
		t.Fatal(m.Owners)
	}
	if m := join(t, s, url, token, b.key).kind("room"); *m.You != 1 { // its phone was only asleep: a free place will do
		t.Fatalf("%+v", m)
	}
	// Whoever opened the room keeps the lead while away sending the link.
	a.conn.CloseNow()
	time.Sleep(20 * time.Millisecond)
	s.sweep(time.Now().Add(lobbyHold + time.Second))
	if m := join(t, s, url, token, key).kind("room"); *m.You != 0 || *m.Leader != 0 {
		t.Fatalf("%+v", m)
	}
}

func TestAnAbsentPlayerKeepsTheSeatInABattle(t *testing.T) {
	s, url, token, pages := battle(t, 2)
	pages[1].conn.CloseNow()
	pages[0].until("away", func(m message) bool { return m.T == "room" && len(m.Players) == 2 && !m.Players[1].Here })
	s.sweep(time.Now().Add(lobbyHold + time.Second))
	join(t, s, url, token, pages[1].key).kind("begin")
}

func TestStatusSaysWhoIsPlayingButNotHowToGetIn(t *testing.T) {
	status := func(url string) string {
		res, err := http.Get(url + "/status")
		if err != nil || res.StatusCode != 200 || !strings.HasPrefix(res.Header.Get("Content-Type"), "text/plain") {
			t.Fatal(err, res)
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		return string(b)
	}
	_, url := serve(t)
	if got := status(url); !strings.HasPrefix(got, "Nobody is playing") {
		t.Fatal(got)
	}
	_, url, token, pages := battle(t, 2)
	got := status(url)
	if !strings.HasPrefix(got, "2 players here, 1 battle running") || !strings.Contains(got, "mission 2, hard") || !strings.Contains(got, "Player 2") {
		t.Fatal(got)
	}
	if strings.Contains(got, token) || strings.Contains(got, pages[0].key) {
		t.Fatal("shows a way in")
	}
	pages[1].conn.CloseNow()
	pages[0].until("away", func(m message) bool { return m.T == "room" && !m.Players[1].Here })
	if got := status(url); !strings.HasPrefix(got, "1 player here") || !strings.Contains(got, "Player 2 (away)") {
		t.Fatal(got)
	}
}

func TestNamesAreCleaned(t *testing.T) {
	for in, want := range map[string]string{"Ann": "Ann", "  Дмитро  З ": "Дмитро З", "<b>&\"'`\\x": "bx", "a\n\u202eb": "ab", "123456789012345678901234": "12345678901234567890", "": "", "🤖 Bo": "🤖 Bo"} {
		if got := cleanName(in); got != want {
			t.Errorf("%q: %q, want %q", in, got, want)
		}
	}
}

func TestLeavingTheLobbyFreesThePlace(t *testing.T) {
	s, url := serve(t)
	token, key := create(t, url)
	a := join(t, s, url, token, key)
	b := join(t, s, url, token, "")
	b.send(message{T: "leave"})
	a.until("alone with all mechs", func(m message) bool {
		return m.T == "room" && len(m.Players) == 1 && m.Owners[1] == 0
	})
	a.send(message{T: "leave"}) // nobody left: must not divide the mechs among none
	time.Sleep(20 * time.Millisecond)
	if m := join(t, s, url, token, "").kind("room"); len(m.Players) != 1 || m.Owners[3] != *m.You {
		t.Fatalf("%+v", m)
	}
}

func TestAQuietConnectionStillHearsFromTheServer(t *testing.T) {
	pingEvery = 20 * time.Millisecond
	defer func() { pingEvery = 10 * time.Second }()
	s, url := serve(t)
	token, key := create(t, url)
	join(t, s, url, token, key).kind("beat")
}

// restart is the same server after a crash: same key and game, no rooms.
func restart(t *testing.T, s *server) (*server, string) {
	fresh := &server{key: s.key, build: s.build, files: s.files, rooms: map[string]*room{}, counts: map[string]int{}, given: s.given}
	web := httptest.NewServer(fresh.handler())
	t.Cleanup(web.Close)
	return fresh, web.URL
}

var both = []status{{Seat: 0, Here: true}, {Seat: 1, Here: true}}

func copyAt(turn int, state string) message {
	return message{T: "restore", Turn: turn, State: state, Seed: 7, Mission: 1, Difficulty: "hard", Owners: []int{0, 1, 0, 1}, Home: []int{0, 1, 0, 1}, Players: both}
}

func TestBattleOutlivesTheServer(t *testing.T) {
	s, _, token, pages := battle(t, 2)
	s, url := restart(t, s)
	b := join(t, s, url, token, pages[1].key)
	b.kind("recover")
	b.send(copyAt(400, "behind"))
	if m := open(t, s, url, token, ""); true { // a stranger with the link gets no seat meanwhile
		ctx, done := context.WithTimeout(context.Background(), time.Second)
		if _, _, err := m.conn.Read(ctx); err == nil {
			t.Fatal("a stranger was answered")
		}
		done()
	}
	a := join(t, s, url, token, pages[0].key)
	a.kind("recover")
	a.send(copyAt(420, "ahead"))
	for seat, p := range []*page{a, b} {
		m := p.kind("begin")
		if m.State != "ahead" || m.Turn != 420 || m.Seed != 7 || m.Mission != 1 {
			t.Fatalf("seat %d got %+v", seat, m)
		}
		if n := p.kind("turn"); n.N != 421 {
			t.Fatal("turns go on from", n.N)
		}
	}
	if m := open(t, s, url, token, "").kind("error"); m.Code != "started" {
		t.Fatal(m)
	}
}

func TestRestoredBattleDoesNotWaitForever(t *testing.T) {
	regroup = 150 * time.Millisecond
	defer func() { regroup = 5 * time.Second }()
	s, _, token, pages := battle(t, 2)
	s, url := restart(t, s)
	a := join(t, s, url, token, pages[0].key)
	a.send(copyAt(50, "x"))
	a.kind("begin")
	a.until("the missing one's mechs", func(m message) bool { return strings.Contains(string(encode(m)), `"owners":[0,0,0,0]`) })
	b := join(t, s, url, token, pages[1].key) // late, and it still has its seat
	if m := b.kind("begin"); m.Turn != 50 {
		t.Fatal(m)
	}
	a.until("mechs back", func(m message) bool { return strings.Contains(string(encode(m)), `"kind":"owners","owners":[0,1,0,1]`) })
}

func TestReloadedPageFindsTheLobbyAndALaterCopyStillCounts(t *testing.T) {
	regroup = 50 * time.Millisecond
	defer func() { regroup = 5 * time.Second }()
	s, _, token, pages := battle(t, 2)
	s, url := restart(t, s)
	b := join(t, s, url, token, pages[1].key)
	b.send(message{T: "restore"})
	b.until("the lobby", func(m message) bool { return m.T == "room" && m.Phase == "lobby" })
	a := join(t, s, url, token, pages[0].key)
	a.kind("recover")
	a.send(copyAt(9, "x"))
	if m := b.kind("begin"); m.Turn != 9 {
		t.Fatal(m)
	}
}

func TestSomeoneAwayBeforeTheRestartKeepsTheSeatAndAnEndedBattleStaysEnded(t *testing.T) {
	s, _, token, pages := battle(t, 2)
	s, url := restart(t, s)
	a := join(t, s, url, token, pages[0].key)
	m := copyAt(30, "x")
	m.Owners, m.Players = []int{0, 0, 0, 0}, []status{{Seat: 0, Here: true}, {Seat: 1}} // seat 1 was gone, its mechs passed on
	a.send(m)
	a.kind("begin")
	b := join(t, s, url, token, pages[1].key)
	b.kind("begin")
	a.send(message{T: "end", Turn: 30})
	a.until("the lobby", func(m message) bool { return m.T == "room" && m.Phase == "lobby" })
	b.conn.CloseNow()
	late := join(t, s, url, token, pages[1].key)
	late.send(copyAt(99, "old"))
	time.Sleep(30 * time.Millisecond)
	s.mu.Lock()
	r := s.rooms[token]
	s.mu.Unlock()
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.battle {
		t.Fatal("an ended battle came back")
	}
}

func TestOnlyASignedSeatBringsARoomBack(t *testing.T) {
	s, _, token, pages := battle(t, 2)
	old := s.seatKey(token, 1, "", time.Now().Add(-seatKeyLife-time.Minute).UnixMilli())
	s, url := restart(t, s)
	key := pages[1].key
	forged := key[:len(key)-3] + "AAA"
	for name, try := range map[string][2]string{"no key": {token, ""}, "forged": {token, forged}, "another room": {secret(), key}, "expired": {token, old}} {
		if m := open(t, s, url, try[0], try[1]).kind("error"); m.Code != "gone" {
			t.Fatal(name, m)
		}
	}
	if len(s.rooms) != 0 {
		t.Fatal("a room was made")
	}
	p := join(t, s, url, token, key)
	for _, bad := range []func(*message){
		func(m *message) { m.Owners = []int{0, 1, 0, 9} },
		func(m *message) { m.Home = []int{-1, 0, 0, 0} },
		func(m *message) { m.Home = nil },
		func(m *message) { m.Difficulty = "x" },
		func(m *message) { m.Seed = 0 },
		func(m *message) { m.Turn = -1 },
	} {
		m := copyAt(5, "x")
		bad(&m)
		if m.fits() {
			t.Fatalf("accepted %+v", m)
		}
		p.send(m)
	}
	time.Sleep(30 * time.Millisecond)
	s.mu.Lock()
	r := s.rooms[token]
	s.mu.Unlock()
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.battle || r.best != nil {
		t.Fatal("a broken copy was taken")
	}
}

func TestBattleWaitsWhenEveryoneIsGone(t *testing.T) {
	s, url, token, pages := battle(t, 2)
	pages[0].until("turn 5", func(m message) bool { return m.N == 5 })
	pages[0].conn.CloseNow()
	pages[1].conn.CloseNow()
	time.Sleep(60 * time.Millisecond)
	s.mu.Lock()
	r := s.rooms[token]
	s.mu.Unlock()
	r.mu.Lock()
	stopped := r.turn
	r.mu.Unlock()
	time.Sleep(60 * time.Millisecond)
	m := join(t, s, url, token, pages[1].key).kind("begin")
	if len(m.Turns) != stopped {
		t.Fatalf("%d turns, stopped at %d", len(m.Turns), stopped)
	}
	if r.abandoned(time.Now().Add(2 * roomTTL)) {
		t.Fatal("abandoned with a player in it")
	}
}

func TestOddOneOutIsRepaired(t *testing.T) {
	_, _, _, pages := battle(t, 3)
	pages[2].until("turn 60", func(m message) bool { return m.N >= 60 })
	time.Sleep(resyncPause)
	for i, h := range []string{"aa", "aa", "bb"} {
		pages[i].send(message{T: "hash", Turn: 50, Hash: h})
	}
	pages[2].kind("begin")
	pages[1].until("a later turn", func(m message) bool {
		if m.T == "begin" {
			t.Fatal("a page in step was reset")
		}
		return m.N > 80
	})
}

func TestEndOpensTheLobbyAgain(t *testing.T) {
	s, url, token, pages := battle(t, 2)
	pages[1].until("turn 3", func(m message) bool { return m.N == 3 })
	pages[1].send(message{T: "end", Turn: 3}) // not the leader: its battle may have come to differ
	pages[0].until("turn 20", func(m message) bool {
		if m.T == "room" {
			t.Fatal("ended by a player who does not lead")
		}
		return m.N >= 20
	})
	pages[0].send(message{T: "end", Turn: 20})
	pages[0].until("lobby", func(m message) bool { return m.Phase == "lobby" })
	join(t, s, url, token, "")
}

func TestOrdersAreLimited(t *testing.T) {
	_, _, _, pages := battle(t, 2)
	for i := 0; i < 500; i++ {
		pages[1].send(message{T: "cmd", Order: json.RawMessage(`{}`)})
	}
	n := 0
	pages[0].until("turn 60", func(m message) bool { n += len(m.Cmds); return m.N >= 60 })
	if n == 0 || n > 4*ordersPerS {
		t.Fatalf("%d orders got through", n)
	}
}

func TestOnlyGameFilesAreServed(t *testing.T) {
	s, url := serve(t)
	for path, want := range map[string]int{"/": 200, "/index.html": 200, "/js/main.js": 200, "/style.css": 200, "/secret.txt": 404, "/js/../secret.txt": 404, "/js/": 404} {
		res, err := http.Get(url + path)
		if err != nil || res.StatusCode != want {
			t.Errorf("%s: %v %v", path, res.StatusCode, err)
		}
		res.Body.Close()
	}
	if !strings.Contains(s.files["/"].body, s.build) {
		t.Error("the page does not know its build")
	}
}

func TestOldPagesAndOtherSitesAreRefused(t *testing.T) {
	s, url := serve(t)
	token, key := create(t, url)
	old := &server{build: "old"}
	if m := open(t, old, url, token, key).kind("error"); m.Code != "reload" {
		t.Fatal(m)
	}
	ws := strings.Replace(url, "http", "ws", 1) + "/ws"
	_, _, err := websocket.Dial(context.Background(), ws, &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {"https://evil.example"}}})
	if err == nil {
		t.Fatal("another site's page got a socket")
	}
	_ = s
}
