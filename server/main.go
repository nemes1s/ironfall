// Ironfall co-op server: hands out the game's files and runs the rooms (room.go).
//
//	go run . -root .. -addr :8090
//
// Rooms live in memory, so run one instance. Put HTTPS in front of it on the internet.
package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

const (
	maxRooms      = 200
	createsPerMin = 10 // new rooms per address
	failsPerMin   = 10 // wrong links per address
	maxMessage    = 4 << 10
	maxSnapshot   = 256 << 10
	helloTimeout  = 10 * time.Second
	writeTimeout  = 10 * time.Second
	pingEvery     = 10 * time.Second
)

// secret is 128 random bits, 22 characters: a room link or a seat key.
func secret() string {
	b := make([]byte, 16)
	rand.Read(b) // never fails on supported systems (it aborts the program instead)
	return base64.RawURLEncoding.EncodeToString(b)
}

type file struct{ kind, body string }

type server struct {
	build    string
	files    map[string]file
	rules    string // Content-Security-Policy: what a page may load and run
	ipHeader string

	mu     sync.Mutex
	rooms  map[string]*room
	counts map[string]int // "create <ip>" and "fail <ip>" this minute
	minute int64
}

// loadGame reads the game once, so every page served and the build it reports belong together.
func loadGame(root string) (map[string]file, string, string, error) {
	names := []string{"index.html", "style.css"}
	scripts, err := filepath.Glob(filepath.Join(root, "js", "*.js"))
	if err != nil {
		return nil, "", "", err
	}
	for _, s := range scripts {
		names = append(names, "js/"+filepath.Base(s))
	}
	sort.Strings(names)
	files, sum := map[string]file{}, sha256.New()
	kinds := map[string]string{".html": "text/html", ".css": "text/css", ".js": "text/javascript"}
	for _, name := range names {
		body, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(name)))
		if err != nil {
			return nil, "", "", err
		}
		sum.Write([]byte(name))
		sum.Write(body)
		files["/"+name] = file{kinds[filepath.Ext(name)] + "; charset=utf-8", string(body)}
	}
	build := hex.EncodeToString(sum.Sum(nil))[:12]
	page := files["/index.html"]
	stamp := `window.COOP_BUILD = "` + build + `";`
	page.body = strings.Replace(page.body, "<head>", "<head><script>"+stamp+"</script>", 1)
	hash := sha256.Sum256([]byte(stamp))
	// Only our own scripts run. Styles may be inline (the game sets colours that way); fonts are Google's.
	rules := "default-src 'none'; script-src 'self' 'sha256-" + base64.StdEncoding.EncodeToString(hash[:]) + "'; " +
		"style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; " +
		"img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
	files["/index.html"], files["/"] = page, page
	return files, build, rules, nil
}

func newServer(root string) (*server, error) {
	files, build, rules, err := loadGame(root)
	if err != nil {
		return nil, err
	}
	return &server{build: build, files: files, rules: rules, rooms: map[string]*room{}, counts: map[string]int{}}, nil
}

func (s *server) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /rooms", s.createRoom)
	mux.HandleFunc("GET /ws", s.socket)
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		f, ok := s.files[r.URL.Path]
		if !ok {
			http.NotFound(w, r)
			return
		}
		h := w.Header()
		h.Set("Content-Type", f.kind)
		h.Set("Cache-Control", "no-cache")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Content-Security-Policy", s.rules)
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		w.Write([]byte(f.body))
	})
	return mux
}

func (s *server) address(r *http.Request) string {
	if s.ipHeader != "" {
		if v := r.Header.Get(s.ipHeader); v != "" {
			return v
		}
	}
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	return host
}

// tally adds n to an address's count for this minute and returns it. Call with s.mu held.
func (s *server) tally(key string, n int) int {
	if m := time.Now().Unix() / 60; m != s.minute {
		s.minute, s.counts = m, map[string]int{}
	}
	s.counts[key] += n
	return s.counts[key]
}

func (s *server) createRoom(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.tally("create "+s.address(r), 1) > createsPerMin || len(s.rooms) >= maxRooms {
		http.Error(w, "busy", http.StatusTooManyRequests)
		return
	}
	token, key := secret(), secret()
	s.rooms[token] = newRoom(key)
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(map[string]string{"token": token, "seatKey": key})
}

// sweep forgets rooms nobody is in.
func (s *server) sweep(now time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for token, r := range s.rooms {
		if r.abandoned(now) {
			r.close()
			delete(s.rooms, token)
		}
	}
}

// refuse tells a page why it can't play; the page shows the words.
func refuse(ctx context.Context, c *websocket.Conn, code string) {
	c.Write(ctx, websocket.MessageText, encode(message{T: "error", Code: code}))
	c.Close(websocket.StatusNormalClosure, code)
}

func (s *server) socket(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, nil) // refuses other sites' pages
	if err != nil {
		return
	}
	defer conn.CloseNow()
	conn.SetReadLimit(2 * maxSnapshot) // a snapshot travels as a JSON string, its quotes escaped
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	helloCtx, done := context.WithTimeout(ctx, helloTimeout)
	_, data, err := conn.Read(helloCtx)
	done()
	var hello message
	if err != nil || len(data) > maxMessage || json.Unmarshal(data, &hello) != nil || hello.T != "hello" {
		return
	}
	if hello.Build != s.build {
		refuse(ctx, conn, "reload")
		return
	}
	ip := s.address(r)
	s.mu.Lock()
	room, blocked := s.rooms[hello.Token], s.tally("fail "+ip, 0) >= failsPerMin
	if room == nil {
		s.tally("fail "+ip, 1)
	}
	s.mu.Unlock()
	if room == nil || blocked {
		refuse(ctx, conn, "gone")
		return
	}

	c := &client{out: make(chan []byte, 512), drop: cancel}
	if code := room.join(c, hello.SeatKey); code != "" {
		refuse(ctx, conn, code)
		return
	}
	defer room.leave(c)
	go func() { // the only writer from here on
		defer cancel()
		ping := time.NewTicker(pingEvery)
		defer ping.Stop()
		for {
			wctx, done := ctx, context.CancelFunc(func() {})
			var err error
			select {
			case <-ctx.Done():
				return
			case b := <-c.out:
				wctx, done = context.WithTimeout(ctx, writeTimeout)
				err = conn.Write(wctx, websocket.MessageText, b)
			case <-ping.C: // notices a phone that went away without a word
				wctx, done = context.WithTimeout(ctx, writeTimeout)
				err = conn.Ping(wctx)
			}
			done()
			if err != nil {
				return
			}
		}
	}()
	for {
		_, data, err := conn.Read(ctx)
		if err != nil {
			return
		}
		var m message
		if json.Unmarshal(data, &m) != nil || (m.T != "snap" && len(data) > maxMessage) || len(m.State) > maxSnapshot {
			return
		}
		if !room.receive(c, m) {
			return
		}
	}
}

// reachable lists where phones and friends on the same network (Wi-Fi, Tailscale) find it.
func reachable(addr string) []string {
	host, port, err := net.SplitHostPort(addr)
	if err != nil || host != "" {
		return []string{addr}
	}
	found := []string{"localhost:" + port}
	addrs, _ := net.InterfaceAddrs()
	for _, a := range addrs {
		if n, ok := a.(*net.IPNet); ok && n.IP.To4() != nil && !n.IP.IsLoopback() && !n.IP.IsLinkLocalUnicast() {
			found = append(found, net.JoinHostPort(n.IP.String(), port))
		}
	}
	return found
}

func main() {
	root := flag.String("root", "..", "folder holding index.html, style.css and js/")
	addr := flag.String("addr", ":8090", "address to listen on")
	ipHeader := flag.String("ip-header", "", "header your proxy puts the player's address in; only set it behind that proxy")
	flag.Parse()
	s, err := newServer(*root)
	if err != nil {
		log.Fatal(err)
	}
	s.ipHeader = *ipHeader
	go func() {
		for now := range time.Tick(30 * time.Second) {
			s.sweep(now)
		}
	}()
	log.Printf("ironfall co-op, build %s; restart after changing the game", s.build)
	for _, a := range reachable(*addr) {
		log.Printf("  http://%s", a)
	}
	web := &http.Server{Addr: *addr, Handler: s.handler(), ReadHeaderTimeout: 10 * time.Second}
	if err := web.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
