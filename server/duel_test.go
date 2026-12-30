package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

// These run real referees on the real game, so they need Node.

type unit struct {
	Team  int
	Order string
}
type report struct {
	T, Code, Result, Reason, Phase string
	Duel                           bool
	Seed                           int
	Players                        []status
	V                              struct {
		Units map[string]*unit
		Fog   map[string]string
	}
}

// hear reads on to the first message that passes.
func (p *page) hear(what string, ok func(report) bool) report {
	p.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	for {
		_, data, err := p.conn.Read(ctx)
		if err != nil {
			p.t.Fatalf("waiting for %s: %v", what, err)
		}
		var m report
		if json.Unmarshal(data, &m) == nil && ok(m) {
			return m
		}
	}
}
func kindOf(kind string) func(report) bool { return func(m report) bool { return m.T == kind } }

func (p *page) raw(text string) {
	p.t.Helper()
	if err := p.conn.Write(context.Background(), websocket.MessageText, []byte(text)); err != nil {
		p.t.Fatal(err)
	}
}

func duelLobby(t *testing.T, change func(*server)) (s *server, url, token string, a, b *page) {
	t.Helper()
	s, url = serve(t)
	s.duels.root = ".."
	if change != nil {
		change(s)
	}
	token, key := create(t, url)
	a = join(t, s, url, token, key)
	a.send(message{T: "duel"})
	a.hear("a duel", func(m report) bool { return m.T == "room" && m.Duel })
	b = join(t, s, url, token, "")
	b.send(message{T: "ready"})
	a.hear("ready", func(m report) bool { return len(m.Players) == 2 && m.Players[1].Ready })
	a.send(message{T: "start", Difficulty: "easy"})
	return
}

func ids(m report, team int) (list []string) {
	for id, u := range m.V.Units {
		if u.Team == team {
			list = append(list, id)
		}
	}
	return
}

func TestADuelIsForTwoAndTellsEachItsOwnSide(t *testing.T) {
	s, url, token, a, b := duelLobby(t, nil)
	begin := a.hear("begin", kindOf("begin"))
	if other := b.hear("begin", kindOf("begin")); !begin.Duel || begin.Seed <= 0 || other.Seed != begin.Seed {
		t.Fatalf("begin %+v %+v", begin, other)
	}
	va, vb := a.hear("view", kindOf("view")), b.hear("view", kindOf("view"))
	mine, theirs := ids(va, 0), ids(vb, 0)
	if len(mine) != 4 || len(theirs) != 4 || len(ids(va, 1)) != 0 || len(ids(vb, 1)) != 0 {
		t.Fatalf("units %v and %v, enemies %v and %v", mine, theirs, ids(va, 1), ids(vb, 1))
	}
	for _, id := range mine {
		if vb.V.Units[id] != nil {
			t.Fatalf("mech %s is in both views", id)
		}
	}
	if m := open(t, s, url, token, "").kind("error"); m.Code != "started" {
		t.Fatal(m)
	}

	// Orders reach only their sender's own mechs, and what looks like a line for the referee stays inside its order.
	a.raw(`{"t":"cmd","order":{"kind":"none","ids":[],"x":` + "\n" + `{"seat":1,"quit":true}` + "\n" + `}}`)
	// To the other corner: every map joins the two, while any other spot can be walled in and end the order at once.
	a.raw(fmt.Sprintf(`{"t":"cmd","seat":1,"order":{"seat":1,"kind":"move","ids":[%s],"x":1872,"y":176}}`, strings.Join(append(theirs, mine[0]), ",")))
	moved := a.hear("the order", func(m report) bool { return m.V.Units[mine[0]] != nil && m.V.Units[mine[0]].Order == "move" })
	if len(moved.V.Units) == 0 {
		t.Fatal("no units")
	}
	for i := 0; i < 5; i++ { // half a second: longer than it takes to end
		if m := b.hear("view", func(m report) bool { return m.T == "view" || m.T == "over" }); m.T == "over" {
			t.Fatal("a page ended the duel for the other side")
		} else {
			for _, id := range theirs {
				if u := m.V.Units[id]; u != nil && u.Order != "" {
					t.Fatal("moved by the enemy")
				}
			}
		}
	}
	a.send(message{T: "end", Turn: 1})
	a.send(message{T: "snap", Turn: 1, State: "{}"})
	a.hear("still on", kindOf("view"))
}

func TestAPageThatComesBackToADuelGetsItsWholeViewAgain(t *testing.T) {
	s, url, token, a, b := duelLobby(t, nil)
	b.hear("view", kindOf("view"))
	b.conn.CloseNow()
	a.hear("b gone", func(m report) bool { return m.T == "room" && !m.Players[1].Here })
	again := join(t, s, url, token, b.key)
	if m := again.hear("begin or a view", func(m report) bool { return m.T == "begin" || m.T == "view" && len(m.V.Fog) == 48 }); m.T != "begin" {
		t.Fatal("the view came first")
	}
	if m := again.hear("view", kindOf("view")); len(m.V.Fog) != 48 || len(ids(m, 0)) != 4 {
		t.Fatalf("not all of it: %d rows, %v", len(m.V.Fog), m.V.Units)
	}
}

func TestLeavingADuelLosesItAndOpensTheLobby(t *testing.T) {
	s, url, token, a, b := duelLobby(t, nil)
	b.hear("view", kindOf("view"))
	a.send(message{T: "leave"})
	if m := b.hear("over", kindOf("over")); m.Result != "won" || m.Reason != "left" {
		t.Fatalf("%+v", m)
	}
	b.hear("the lobby", func(m report) bool { return m.T == "room" && m.Phase == "lobby" && m.Duel })
	join(t, s, url, token, "").hear("a place", func(m report) bool { return m.T == "room" && len(m.Players) == 2 })
	if m := open(t, s, url, token, "").kind("error"); m.Code != "full" {
		t.Fatal(m)
	}
	for i := 0; s.duels.running.Load() != 0; i++ {
		if i > 100 {
			t.Fatal("the referee is still there")
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestADuelWithoutARefereeGoesBackToTheLobby(t *testing.T) {
	_, _, _, a, _ := duelLobby(t, func(s *server) { s.duels.node = "no-such-program" })
	if m := a.kind("error"); m.Code != "busy" {
		t.Fatal(m)
	}
	_, _, _, a, b := duelLobby(t, func(s *server) { s.duels.max = 0 })
	if m := a.kind("error"); m.Code != "busy" {
		t.Fatal(m)
	}
	b.send(message{T: "ready"})
	a.hear("still a lobby", func(m report) bool { return m.T == "room" && m.Phase == "lobby" })
	_, _, _, a, b = duelLobby(t, func(s *server) { s.duels.node = "false" }) // starts, and fails
	for _, p := range []*page{a, b} {
		if m := p.hear("over", kindOf("over")); m.Code != "failed" {
			t.Fatal(m)
		}
		p.hear("the lobby", func(m report) bool { return m.T == "room" && m.Phase == "lobby" })
	}
}

// Says only whether the key was there: a real environment must never end up in a file or a log.
func TestTheRefereeIsNotGivenTheSigningKey(t *testing.T) {
	dir := t.TempDir()
	out, fake := filepath.Join(dir, "out"), filepath.Join(dir, "node")
	if err := os.WriteFile(fake, []byte("#!/bin/sh\necho \"key ${COOP_KEY:+given}\" > "+out+"\nexit 1\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("COOP_KEY", "a pretend key")
	_, _, _, a, _ := duelLobby(t, func(s *server) { s.duels.node = fake })
	a.hear("over", kindOf("over"))
	if b, err := os.ReadFile(out); err != nil || string(b) != "key \n" {
		t.Fatalf("%v, %q", err, b)
	}
}

func TestAStuckRefereeIsRemoved(t *testing.T) {
	defer func(d time.Duration) { deafAfter = d }(deafAfter)
	deafAfter = 50 * time.Millisecond
	fake := filepath.Join(t.TempDir(), "node")
	if err := os.WriteFile(fake, []byte("#!/bin/sh\nexec /bin/sleep 60\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	s, _, _, a, _ := duelLobby(t, func(s *server) { s.duels.node = fake })
	a.hear("the battle", func(m report) bool { return m.T == "room" && m.Phase == "battle" })
	time.Sleep(100 * time.Millisecond)
	s.sweep(time.Now())
	a.hear("over", kindOf("over"))
}

func TestADuelDoesNotOutliveTheServerButItsRoomDoes(t *testing.T) {
	_, _, token, a, b := duelLobby(t, nil)
	b.hear("view", kindOf("view"))
	next, url := serve(t)
	open := func(key string) *page {
		p := join(t, next, url, token, key)
		p.kind("recover")
		p.send(message{T: "restore", Duel: true, Turn: 9, State: "{}", Seed: 1, Difficulty: "easy", Owners: []int{0, 0, 0, 0}, Home: []int{0, 0, 0, 0}})
		return p
	}
	p := open(a.key)
	open(b.key)
	p.hear("the lobby", func(m report) bool { return m.T == "room" && m.Phase == "lobby" && m.Duel && len(m.Players) == 2 })
}
