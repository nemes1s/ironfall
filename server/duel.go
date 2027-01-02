package main

import (
	"bufio"
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"log"
	"maps"
	"os"
	"os/exec"
	"sync/atomic"
	"time"
)

// A duel is a room for two whose battle runs here, not in the browsers: each is told only what its
// side can see. The battle is the game's own JavaScript, so it runs in a Node process, the referee
// (referee.js), one for each duel. This file starts it and carries messages between it and the room.

//go:embed referee.js
var refereeJS string

const (
	duelSeats = 2
	maxReport = 256 << 10 // a page that just came in gets about 20 KB
	orderCost = 2         // of the budget: 10 orders a second, as each may make the referee look for four routes
)

var deafAfter = 10 * time.Second // a referee that says nothing for this long is stuck

var errBusy = errors.New("too many duels")

// duels is what it takes to start a referee, and how many are running.
type duels struct {
	node    string
	root    string
	max     int32 // at once: a referee takes up to 140 MB, and a twentieth of a fast core
	running atomic.Int32
}

type referee struct {
	in    chan []byte
	kill  context.CancelFunc
	heard time.Time // guarded by the room's lock
	began time.Time
}

// news is a line to the referee: one of these about one seat.
type news struct {
	Seat  int             `json:"seat"`
	Order json.RawMessage `json:"order,omitempty"`
	Here  *bool           `json:"here,omitempty"`
	Quit  bool            `json:"quit,omitempty"`
}

// start runs a referee. `say` gets each message for a seat's page, and `done` whether it ended as it should.
func (d *duels) start(say func(f *referee, seat int, b []byte), done func(f *referee, ok bool)) (*referee, error) {
	if d.running.Add(1) > d.max {
		d.running.Add(-1)
		return nil, errBusy
	}
	ctx, kill := context.WithCancel(context.Background())
	cmd := exec.CommandContext(ctx, d.node, "--max-old-space-size=96", "-e", refereeJS, d.root)
	cmd.Env = []string{} // it works on what players send: it must not have our signing key
	cmd.Stderr = os.Stderr
	in, err := cmd.StdinPipe()
	if err == nil {
		var out interface{ Read([]byte) (int, error) }
		if out, err = cmd.StdoutPipe(); err == nil {
			if err = cmd.Start(); err == nil {
				f := &referee{in: make(chan []byte, 256), kill: kill, heard: time.Now(), began: time.Now()}
				go func() {
					defer in.Close()
					for {
						select {
						case <-ctx.Done():
							return
						case b := <-f.in:
							if _, err := in.Write(b); err != nil {
								return
							}
						}
					}
				}()
				go func() {
					lines := bufio.NewScanner(out)
					lines.Buffer(nil, maxReport)
					for lines.Scan() {
						if b := lines.Bytes(); len(b) > 2 && b[0] >= '0' && b[0] < '0'+duelSeats {
							say(f, int(b[0]-'0'), bytes.Clone(b[2:]))
						}
					}
					if lines.Err() != nil {
						kill()
					}
					err := cmd.Wait()
					kill()
					d.running.Add(-1)
					done(f, err == nil)
				}()
				return f, nil
			}
		}
	}
	kill()
	d.running.Add(-1)
	return nil, err
}

// tell never waits: a referee that no longer reads is of no use.
func (f *referee) tell(n news) {
	b, err := json.Marshal(n) // puts an order on one line, whatever its page sent
	if err != nil {
		return
	}
	select {
	case f.in <- append(b, '\n'):
	default:
		f.kill()
	}
}
func (f *referee) here(seat int, here bool) { f.tell(news{Seat: seat, Here: &here}) }

// ---- The room's side. Call these with r.mu held. ----------------------------------------------

func (r *room) startDuel(c *client) {
	f, err := r.duels.start(r.refereeSays, r.refereeLeft)
	if err != nil {
		log.Printf("no referee: %v", err)
		c.send(encode(message{T: "error", Code: "busy"}))
		return
	}
	r.battle, r.referee, r.turn, r.revived = true, f, 0, false
	r.begun(f.began)
	for _, p := range r.players {
		if p != nil {
			p.ready = false
		}
	}
	r.announce()
	for seat := range duelSeats {
		f.here(seat, true)
	}
}

// refereeSays passes a message on to the page it is for.
func (r *room) refereeSays(f *referee, seat int, b []byte) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.referee != f {
		return
	}
	f.heard = time.Now()
	if p := r.players[seat]; p != nil && p.client != nil {
		p.client.send(b)
	}
}

// refereeLeft: the duel is decided, or the referee failed. Back to the lobby.
func (r *room) refereeLeft(f *referee, ok bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.referee != f {
		return
	}
	if !ok {
		log.Print("a referee failed")
		r.broadcast(message{T: "over", Code: "failed"})
		maps.DeleteFunc(r.fought, func(_ string, at time.Time) bool { return at == f.began }) // it does not count
	}
	r.finish()
	r.announce()
}
