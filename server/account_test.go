package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"
)

// Rooms that `world` opens: seats only for accounts, by callsign (server/cloudflare/worker.mjs asks).

const heron, owl, wolf = "Grey Heron 42", "Silver Owl 90", "Scarlet Harrier 77" // the last is as long as they get

var claims = time.Now().UnixMilli()

func world(t *testing.T, url string, ask message) message {
	t.Helper()
	if ask.At == 0 && ask.T != "ask" { // as the database numbers them
		claims++
		ask.At = claims
	}
	res, err := http.Post(url+"/seat", "application/json", bytes.NewReader(encode(ask)))
	if err != nil || res.StatusCode != 200 {
		t.Fatal(err, res)
	}
	defer res.Body.Close()
	var said message
	if err := json.NewDecoder(res.Body).Decode(&said); err != nil {
		t.Fatal(err)
	}
	return said
}
func seat(t *testing.T, url, token, name string) string {
	t.Helper()
	said := world(t, url, message{T: "seat", Token: token, Name: name})
	if said.Code != "" || said.SeatKey == "" {
		t.Fatalf("no seat for %s: %+v", name, said)
	}
	return said.SeatKey
}

// accountRoom is a room `world` opened, with these players in it.
func accountRoom(t *testing.T, duel bool, names ...string) (s *server, url, token string, pages []*page) {
	t.Helper()
	s, url = serve(t)
	s.duels.root, token = "..", secret()
	said := world(t, url, message{T: "open", Token: token, Name: names[0], Duel: duel})
	if said.Code != "" || said.Duel != duel {
		t.Fatalf("not opened: %+v", said)
	}
	pages = append(pages, join(t, s, url, token, said.SeatKey))
	for _, name := range names[1:] {
		p := join(t, s, url, token, seat(t, url, token, name))
		p.send(message{T: "ready"})
		pages = append(pages, p)
	}
	pages[0].hear("all ready", func(m report) bool {
		ready := 0
		for _, p := range m.Players {
			if p.Ready {
				ready++
			}
		}
		return ready == len(names)-1
	})
	return
}

func TestOnlyWorldGivesSeatsInAnAccountRoom(t *testing.T) {
	s, url, token, pages := accountRoom(t, false, heron, owl)
	forged := pages[1].key[:len(pages[1].key)-3] + "AAA"
	other := s.seatKey(secret(), 1, owl, claims+1)
	for what, key := range map[string]string{"no key": "", "forged": forged, "another room's": other} {
		if m := open(t, s, url, token, key).kind("error"); m.Code != "freed" {
			t.Fatalf("%s: %+v", what, m)
		}
	}
	// a page cannot call itself something else
	p := open(t, s, url, token, seat(t, url, token, wolf))
	p.send(message{T: "hello", Name: owl})
	m := p.kind("room")
	if len(m.Players) != 3 || m.Players[0].Name != heron || m.Players[1].Name != owl || m.Players[2].Name != wolf {
		t.Fatalf("%+v", m.Players)
	}
	if said := world(t, url, message{T: "seat", Token: secret(), Name: owl}); said.Code != "gone" {
		t.Fatalf("a seat in a room nobody opened: %+v", said)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.rooms) != 1 {
		t.Fatal("asking opened a room")
	}
}

func TestAnAccountRoomFillsUpAndLocksLikeAnyOther(t *testing.T) {
	_, url, token, pages := accountRoom(t, true, heron, owl)
	if said := world(t, url, message{T: "seat", Token: token, Name: wolf}); said.Code != "full" {
		t.Fatalf("three in a duel: %+v", said)
	}
	pages[0].send(message{T: "start", Difficulty: "easy"})
	pages[1].hear("begin", kindOf("begin"))
	if said := world(t, url, message{T: "seat", Token: token, Name: wolf}); said.Code != "started" {
		t.Fatalf("%+v", said)
	}
}

func TestANewKeySendsTheFirstPageAwayForGood(t *testing.T) {
	s, url, token, pages := accountRoom(t, false, heron, owl)
	first := pages[1]
	second := join(t, s, url, token, seat(t, url, token, owl)) // in the lobby
	if m := first.kind("error"); m.Code != "moved" {
		t.Fatal(m)
	}
	if m := open(t, s, url, token, first.key).kind("error"); m.Code != "moved" {
		t.Fatalf("the old key: %+v", m)
	}
	second.send(message{T: "ready"})
	pages[0].until("ready again", func(m message) bool { return len(m.Players) == 2 && m.Players[1].Ready })
	pages[0].send(message{T: "start", Mission: 1, Difficulty: "easy"})
	second.kind("begin")
	third := seat(t, url, token, owl) // and in the battle
	if m := second.kind("error"); m.Code != "moved" {
		t.Fatal(m)
	}
	p := join(t, s, url, token, third)
	p.kind("begin")
	p.kind("turn")
	if m := open(t, s, url, token, second.key).kind("error"); m.Code != "moved" {
		t.Fatal(m)
	}
	p.kind("turn") // the one who has the seat noticed nothing
	// Who leaves for good cannot come back with any of them.
	p.send(message{T: "leave"})
	time.Sleep(20 * time.Millisecond)
	if m := open(t, s, url, token, third).kind("error"); m.Code != "started" {
		t.Fatal(m)
	}
}

func TestAPlaceGivenUpInTheLobbyIsAskedForAgain(t *testing.T) {
	s, url, token, pages := accountRoom(t, false, heron, owl)
	pages[1].conn.CloseNow()
	pages[0].until("away", func(m message) bool { return m.T == "room" && len(m.Players) == 2 && !m.Players[1].Here })
	s.sweep(time.Now().Add(lobbyHold + time.Second))
	// The player may have begun another battle since: only `world` knows.
	if m := open(t, s, url, token, pages[1].key).kind("error"); m.Code != "freed" {
		t.Fatal(m)
	}
	join(t, s, url, token, seat(t, url, token, owl)).kind("room")
}

func TestWorldHearsWhoStillHasABattle(t *testing.T) {
	_, url, token, pages := accountRoom(t, false, heron, owl)
	ask := func(name string) message { return world(t, url, message{T: "ask", Token: token, Name: name}) }
	if a := ask(owl); !a.Seated || a.Rest != 0 {
		t.Fatalf("in the lobby: %+v", a)
	}
	if a := ask(wolf); a.Seated || a.Rest != 0 || a.SeatKey != "" {
		t.Fatalf("a stranger: %+v", a)
	}
	pages[0].send(message{T: "start", Mission: 1, Difficulty: "easy"})
	pages[1].kind("begin")
	pages[1].send(message{T: "leave"})
	time.Sleep(20 * time.Millisecond)
	if a := ask(owl); a.Seated || a.Rest < 295 || a.Rest > 300 {
		t.Fatalf("left a battle that had just begun: %+v", a)
	}
	if a := ask(heron); !a.Seated {
		t.Fatalf("still in it: %+v", a)
	}
	if a := world(t, url, message{T: "ask", Token: secret(), Name: owl}); a.Code != "gone" {
		t.Fatalf("no such room: %+v", a)
	}
}

func TestTheNextBattleWaitsFiveMinutes(t *testing.T) {
	defer func(d time.Duration) { battlePause = d }(battlePause)
	_, _, _, pages := accountRoom(t, false, heron, owl)
	start := func() {
		pages[1].send(message{T: "ready"})
		pages[0].until("ready", func(m message) bool { return m.T == "room" && m.Players[1].Ready })
		pages[0].send(message{T: "start", Mission: 1, Difficulty: "easy"})
	}
	pages[0].send(message{T: "start", Mission: 1, Difficulty: "easy"})
	pages[0].until("turn 3", func(m message) bool { return m.N == 3 })
	pages[0].send(message{T: "end", Turn: 3})
	pages[1].until("lobby", func(m message) bool { return m.T == "room" && m.Phase == "lobby" })
	start()
	if m := pages[0].kind("error"); m.Code != "rest" || m.Rest < 295 || m.Rest > 300 {
		t.Fatalf("%+v", m)
	}
	battlePause = 10 * time.Millisecond
	time.Sleep(battlePause)
	pages[0].send(message{T: "start", Mission: 1, Difficulty: "easy"})
	pages[0].kind("begin")
	// On your own network nobody waits.
	battlePause = time.Hour
	_, _, _, pages = battle(t, 2)
	pages[0].until("turn 3", func(m message) bool { return m.N == 3 })
	pages[0].send(message{T: "end", Turn: 3})
	pages[1].until("lobby", func(m message) bool { return m.T == "room" && m.Phase == "lobby" })
	start()
	pages[0].kind("begin")
}

func TestABattleThatNeverBeganOrWasCalledOffDoesNotCount(t *testing.T) {
	for _, node := range []string{"no-such-program", "false"} { // does not start; starts and fails
		s, url, token, pages := accountRoom(t, true, heron, owl)
		s.duels.node = node
		pages[0].send(message{T: "start", Difficulty: "easy"})
		pages[0].hear("no duel", func(m report) bool { return m.T == "error" || m.T == "over" })
		if a := world(t, url, message{T: "ask", Token: token, Name: owl}); a.Rest != 0 {
			t.Fatalf("%s: %+v", node, a)
		}
	}
}

func TestCallsignsOutliveTheServer(t *testing.T) {
	s, url, token, pages := accountRoom(t, false, heron, owl)
	pages[0].send(message{T: "start", Mission: 1, Difficulty: "easy"})
	pages[1].kind("begin")
	moved := pages[1].key
	pages[1] = join(t, s, url, token, seat(t, url, token, owl))
	s, url = restart(t, s)
	for i, p := range pages {
		pages[i] = join(t, s, url, token, p.key)
		m := copyAt(40, "x")
		m.Players = []status{{Seat: 0, Here: true, Name: "someone else"}, {Seat: 1, Here: true, Name: "someone else"}}
		pages[i].send(m)
	}
	if m := pages[0].until("both", func(m message) bool { return m.T == "room" && len(m.Players) == 2 }); m.Players[0].Name != heron || m.Players[1].Name != owl {
		t.Fatalf("%+v", m.Players)
	}
	pages[0].kind("begin")
	if m := open(t, s, url, token, moved).kind("error"); m.Code != "moved" {
		t.Fatalf("the page sent away before the restart is back: %+v", m)
	}
	if m := open(t, s, url, token, "").kind("error"); m.Code != "started" {
		t.Fatal(m)
	}
	if a := world(t, url, message{T: "ask", Token: token, Name: owl}); !a.Seated {
		t.Fatalf("%+v", a)
	}
}

// Where the room's name ends and the key's text begins must not be open to choice.
func TestASeatKeyFitsOneRoomOnly(t *testing.T) {
	s, _ := serve(t)
	now := time.Now()
	token := strings.Repeat("A", 22)
	at := now.UnixMilli()
	if seat, name, when := s.seatOf(token, s.seatKey(token, 2, heron, at), now); seat != 2 || name != heron || when != at {
		t.Fatal(seat, name, when)
	}
	if seat, name, _ := s.seatOf(token, s.seatKey(token, 1, "", at), now); seat != 1 || name != "" {
		t.Fatal(seat, name)
	}
	if a, b := s.signature(token, []byte("xy")), s.signature(token+"x", []byte("y")); string(a) == string(b) {
		t.Fatal("one signature for two rooms")
	}
}

func TestTheServerFillsUpForWorldToo(t *testing.T) {
	s, url := serve(t)
	for i := 0; i < maxRooms; i++ {
		world(t, url, message{T: "open", Token: secret(), Name: heron})
	}
	if said := world(t, url, message{T: "open", Token: secret(), Name: owl}); said.Code != "busy" || len(s.rooms) != maxRooms {
		t.Fatalf("%+v, %d rooms", said, len(s.rooms))
	}
	for _, bad := range []string{"", "{", "[]", `{"t":"open"}`, `{"t":"open","token":"x"}`, `{"t":"open","name":"x"}`, `{"t":"open","token":"x","name":"x"}`} {
		res, err := http.Post(url+"/seat", "", strings.NewReader(bad))
		if err != nil || res.StatusCode != 400 {
			t.Fatal(bad, err, res.StatusCode)
		}
		res.Body.Close()
	}
}

func must(b []byte, err error) []byte {
	if err != nil {
		panic(err)
	}
	return b
}

func TestOnlyTheLatestClaimCounts(t *testing.T) {
	s, url, token, pages := accountRoom(t, false, heron, owl)
	now := claims
	other := secret()
	// A claim that was overtaken gets nothing, and takes nothing away.
	for _, kind := range []string{"open", "seat", "out"} {
		if said := world(t, url, message{T: kind, Token: other, Name: owl, At: now - 1}); said.Code != "elsewhere" || said.SeatKey != "" {
			t.Fatalf("%s: %+v", kind, said)
		}
	}
	if said := world(t, url, message{T: "ask", Token: token, Name: owl}); !said.Seated || len(s.rooms) != 1 {
		t.Fatalf("%+v", said)
	}
	// A newer one gives up the seat in the other room, in the middle of a battle too.
	pages[0].send(message{T: "start", Mission: 1, Difficulty: "easy"})
	pages[1].kind("begin")
	if said := world(t, url, message{T: "open", Token: other, Name: owl}); said.SeatKey == "" {
		t.Fatalf("%+v", said)
	}
	if m := pages[1].kind("error"); m.Code != "moved" {
		t.Fatal(m)
	}
	if said := world(t, url, message{T: "ask", Token: token, Name: owl}); said.Seated {
		t.Fatal("two seats")
	}
	if m := open(t, s, url, token, pages[1].key).kind("error"); m.Code != "moved" {
		t.Fatal(m)
	}
}

func TestClaimsNotedOutsideAreTakenBack(t *testing.T) {
	s, url, token, pages := accountRoom(t, false, heron, owl)
	t.Setenv("COOP_GIVEN", string(must(json.Marshal(map[string]int64{s.mark(owl): claims + 1}))))
	after, err := newServer(s.duels.root, "", s.key)
	if err != nil {
		t.Fatal(err)
	}
	s, url = restart(t, after)
	if m := open(t, s, url, token, pages[1].key).kind("error"); m.Code != "moved" || len(s.rooms) != 0 {
		t.Fatalf("%+v, %d rooms", m, len(s.rooms))
	}
	join(t, s, url, token, pages[0].key)
	s.sweep(time.Now().Add(seatKeyLife + time.Minute))
	if len(s.given) != 0 {
		t.Fatal("kept for ever", s.given)
	}
}

func TestWhoIsOutKeepsTheSeatAndWhoLeavesDoesNot(t *testing.T) {
	s, url, token, pages := accountRoom(t, false, heron, owl)
	for _, kind := range []string{"out", "leave"} {
		if said := world(t, url, message{T: kind, Token: token, Name: owl}); said.Code != "" || said.SeatKey != "" {
			t.Fatalf("%s: %+v", kind, said)
		}
		if kind == "out" {
			if m := pages[1].kind("error"); m.Code != "freed" {
				t.Fatal(m)
			}
		}
		if said := world(t, url, message{T: "ask", Token: token, Name: owl}); said.Seated != (kind == "out") {
			t.Fatalf("%s: %+v", kind, said)
		}
		if m := open(t, s, url, token, pages[1].key).kind("error"); m.Code != "moved" {
			t.Fatal(kind, m)
		}
	}
	if said := world(t, url, message{T: "out", Token: token, Name: wolf}); said.Seated {
		t.Fatal("signing out took a seat")
	}
}
