// Iron Hunger co-op server: hands out the game's files and runs the rooms (room.go) and duels (duel.go).
//
//	go run . -root .. -addr :8090
//
// Rooms live in memory, so run one instance. After a restart the browsers bring their battle
// back (room.go), if the signing key is the same: COOP_KEY, or -key-file. Put HTTPS in front of it on the internet.
package main

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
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
	seatKeyLife   = 12 * time.Hour // how long a seat key can bring a lost room back
)

var pingEvery = 10 * time.Second // a variable so the tests don't have to wait

// secret is 128 random bits, 22 characters: a room link.
func secret() string {
	b := make([]byte, 16)
	rand.Read(b) // never fails on supported systems (it aborts the program instead)
	return base64.RawURLEncoding.EncodeToString(b)
}

// A seat key is random bits, when it was made (for an account: its claim, see claim), which seat, the callsign
// if it is an account's, and a signature over those and the room, so a server that has forgotten the room still
// knows whose seat it was.
const seatKeyBody = 16 + 8 + 1 // and the callsign

func (s *server) signature(token string, body []byte) []byte {
	h := hmac.New(sha256.New, s.key)
	fmt.Fprintf(h, "%d:%s", len(token), token)
	h.Write(body)
	return h.Sum(nil)
}
func (s *server) seatKey(token string, seat int, name string, at int64) string {
	b := make([]byte, 16, seatKeyBody+len(name)+sha256.Size)
	rand.Read(b)
	b = append(append(binary.BigEndian.AppendUint64(b, uint64(at)), byte(seat)), name...)
	return base64.RawURLEncoding.EncodeToString(append(b, s.signature(token, b)...))
}

// seatOf reads a seat key we signed for this room in the last hours; -1 for any other.
func (s *server) seatOf(token, key string, now time.Time) (seat int, name string, at int64) {
	b, err := base64.RawURLEncoding.DecodeString(key)
	end := len(b) - sha256.Size
	if err != nil || end < seatKeyBody || !hmac.Equal(b[end:], s.signature(token, b[:end])) {
		return -1, "", 0
	}
	at = int64(binary.BigEndian.Uint64(b[16:]))
	if now.Sub(time.UnixMilli(at)) > seatKeyLife || int(b[24]) >= seats {
		return -1, "", 0
	}
	return int(b[24]), string(b[seatKeyBody:end]), at
}

// mark is how a player's latest claim is noted, also outside this program (worker.mjs makes the same): not by name.
func (s *server) mark(name string) string {
	sum := sha256.Sum256([]byte(string(s.key) + ":" + name))
	return hex.EncodeToString(sum[:])
}

// claim makes this the player's latest claim to a seat, and says if it is: a later one may have overtaken it.
// Whoever gives the seats numbers them upwards for each player. Any seat in another room is given up with it, so
// nobody ever has two. Call with s.mu held, and hold it until the seat is taken.
func (s *server) claim(name string, at int64, room *room, code string) bool {
	id := s.mark(name)
	if at <= s.given[id] {
		return at == s.given[id]
	}
	s.given[id] = at
	for _, r := range s.rooms {
		if r != room {
			r.drop(name, code)
		}
	}
	return true
}

// signingKey comes from the environment, else from a file made on the first run; with neither,
// battles don't outlive the server.
func signingKey(path string) ([]byte, error) {
	if v := os.Getenv("COOP_KEY"); len(v) >= 32 {
		return []byte(v), nil
	}
	if path != "" {
		if b, err := os.ReadFile(path); err == nil && len(b) >= 32 {
			return b, nil
		}
	}
	key := []byte(secret() + secret())
	if path == "" {
		return key, nil
	}
	return key, os.WriteFile(path, key, 0o600)
}

type file struct{ kind, body string }

type server struct {
	build    string
	files    map[string]file
	rules    string // Content-Security-Policy: what a page may load and run
	ipHeader string
	key      []byte // signs seat keys
	duels    duels

	mu     sync.Mutex
	rooms  map[string]*room
	counts map[string]int   // "create <ip>" and "fail <ip>" this minute
	given  map[string]int64 // mark of a callsign -> its latest claim to a seat
	minute int64
}

// loadGame reads the game once, so every page served and the build it reports belong together. Battles on
// another address than the page: the page is told where, and may connect there.
func loadGame(root, battles string) (map[string]file, string, string, error) {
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
	stamp, reach := `window.COOP_BUILD = "`+build+`";`, "'self'"
	if battles != "" {
		stamp += ` window.COOP_AT = "` + battles + `";`
		reach += " " + battles + " ws" + strings.TrimPrefix(battles, "http")
	}
	page.body = strings.Replace(page.body, "<head>", "<head><script>"+stamp+"</script>", 1)
	hash := sha256.Sum256([]byte(stamp))
	// Only our own scripts run. Styles may be inline (the game sets colours that way).
	rules := "default-src 'none'; script-src 'self' 'sha256-" + base64.StdEncoding.EncodeToString(hash[:]) + "'; " +
		"style-src 'self' 'unsafe-inline'; font-src 'self'; " +
		"img-src 'self' data:; connect-src " + reach + "; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
	files["/index.html"], files["/"] = page, page
	// Not part of the build: a font cannot put two pages out of step, and the hosted server has none.
	for ext, kind := range map[string]string{".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8"} {
		fonts, err := filepath.Glob(filepath.Join(root, "assets", "fonts", "*"+ext))
		if err != nil {
			return nil, "", "", err
		}
		for _, p := range fonts {
			body, err := os.ReadFile(p)
			if err != nil {
				return nil, "", "", err
			}
			files["/assets/fonts/"+filepath.Base(p)] = file{kind, string(body)}
		}
	}
	return files, build, rules, nil
}

// pageHeaders go with every game file, from here or from Cloudflare.
func (s *server) pageHeaders() [][2]string {
	return [][2]string{
		{"X-Content-Type-Options", "nosniff"},
		{"Referrer-Policy", "no-referrer"},
		{"Content-Security-Policy", s.rules},
		{"Cross-Origin-Opener-Policy", "same-origin"},
	}
}

// export writes the game as static files for Cloudflare: the same stamped page and rules as served
// here, so its build matches this server's, plus the pictures.
func (s *server) export(root, out string) error {
	files := map[string][]byte{}
	for name, f := range s.files {
		if name != "/" {
			files[name] = []byte(f.body)
		}
	}
	pictures, err := filepath.Glob(filepath.Join(root, "assets", "*", "*.png"))
	if err != nil {
		return err
	}
	for _, p := range pictures {
		name, err := filepath.Rel(root, p)
		if err != nil {
			return err
		}
		if files[name], err = os.ReadFile(p); err != nil {
			return err
		}
	}
	headers := "/*\n  Strict-Transport-Security: max-age=31536000\n"
	for _, h := range s.pageHeaders() {
		headers += "  " + h[0] + ": " + h[1] + "\n"
	}
	files["_headers"] = []byte(headers)
	for name, body := range files {
		to := filepath.Join(out, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(to, body, 0o644); err != nil {
			return err
		}
	}
	return nil
}

func newServer(root, battles string, key []byte) (*server, error) {
	files, build, rules, err := loadGame(root, battles)
	if err != nil {
		return nil, err
	}
	given := map[string]int64{} // the claims from before a restart (worker.mjs): without them a key that was taken away is good again
	if v := os.Getenv("COOP_GIVEN"); v != "" {
		if err := json.Unmarshal([]byte(v), &given); err != nil {
			return nil, fmt.Errorf("COOP_GIVEN: %w", err)
		}
	}
	return &server{key: key, build: build, files: files, rules: rules, rooms: map[string]*room{}, counts: map[string]int{}, given: given, duels: duels{node: "node", root: root, max: 6}}, nil
}

func (s *server) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /rooms", s.createRoom)
	mux.HandleFunc("POST /seat", s.seatForAccount)
	mux.HandleFunc("GET /ws", s.socket)
	// Open co-op pages call this so the hosted server is not put to sleep under them.
	mux.HandleFunc("POST /awake", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusNoContent) })
	mux.HandleFunc("GET /status", s.status) // hosted: behind a password (gate.mjs)
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		f, ok := s.files[r.URL.Path]
		if !ok {
			http.NotFound(w, r)
			return
		}
		h := w.Header()
		h.Set("Content-Type", f.kind)
		h.Set("Cache-Control", "no-cache")
		for _, p := range s.pageHeaders() {
			h.Set(p[0], p[1])
		}
		w.Write([]byte(f.body))
	})
	return mux
}

// status says who is playing, for whoever wants to deploy. Never a room's token: that is the way in.
func (s *server) status(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	here, battles, rows := 0, 0, []string{}
	for _, room := range s.rooms {
		n, battle, row := room.describe()
		here += n
		if battle && n > 0 {
			battles++
		}
		rows = append(rows, row)
	}
	sort.Strings(rows)
	plural := func(n int, what string) string {
		if n != 1 {
			what += "s"
		}
		return fmt.Sprintf("%d %s", n, what)
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if here == 0 {
		fmt.Fprint(w, "Nobody is playing.\n")
	} else {
		fmt.Fprintf(w, "%s here, %s running.\n", plural(here, "player"), plural(battles, "battle"))
	}
	if len(rows) > 0 {
		fmt.Fprintf(w, "\n%s\n", strings.Join(rows, "\n"))
	}
	fmt.Fprintf(w, "\nbuild %s\n", s.build)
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
	token := secret()
	room := s.newRoom(token)
	room.players[0] = &player{key: room.newKey(0, "", time.Now().UnixMilli()), left: time.Now()}
	room.deal()
	s.rooms[token] = room
	key := room.players[0].key
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(map[string]string{"token": token, "seatKey": key})
}

func (s *server) newRoom(token string) *room {
	return &room{emptyAt: time.Now(), duels: &s.duels, fought: map[string]time.Time{}, newKey: func(seat int, name string, at int64) string { return s.seatKey(token, seat, name, at) }}
}

// seatForAccount answers the hosted page's own server, which knows its players by account and tells us only
// their callsigns: `open` a room, a new key to a `seat`, `ask` whether someone still has one, `out` with the page
// that has it (signed out; the seat is kept), or `leave` for good (the account is gone). All but `ask` come with the
// number of the claim. The door (gate.mjs) lets nobody else here. Under `npm run coop` nobody asks, and rooms come
// from createRoom.
func (s *server) seatForAccount(w http.ResponseWriter, r *http.Request) {
	var ask message
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1000)).Decode(&ask) != nil || ask.Token == "" || ask.Name == "" || ask.T != "ask" && ask.At <= 0 {
		http.Error(w, "not understood", http.StatusBadRequest)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write(encode(s.account(ask)))
}
func (s *server) account(ask message) message {
	s.mu.Lock()
	defer s.mu.Unlock()
	room := s.rooms[ask.Token]
	switch ask.T {
	case "leave":
		s.claim(ask.Name, ask.At, nil, "freed")
		return message{T: "seat"}
	case "open", "seat", "out":
		if !s.claim(ask.Name, ask.At, room, "moved") {
			return message{T: "seat", Code: "elsewhere"}
		}
	}
	if room == nil && ask.T == "open" {
		if len(s.rooms) >= maxRooms {
			return message{T: "seat", Code: "busy"}
		}
		room = s.newRoom(ask.Token)
		room.accounts, room.duel = true, ask.Duel
		s.rooms[ask.Token] = room
	}
	if room == nil {
		return message{T: "seat", Code: "gone"}
	}
	return room.account(ask)
}

// sweep forgets rooms nobody is in, and lobby places nobody came back to.
func (s *server) sweep(now time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for token, r := range s.rooms {
		if r.abandoned(now) {
			r.close()
			delete(s.rooms, token)
		} else {
			r.tidy(now)
		}
	}
	for id, at := range s.given {
		if now.Sub(time.UnixMilli(at)) > seatKeyLife {
			delete(s.given, id) // no key from before can be good any more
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
	seat, name, at := s.seatOf(hello.Token, hello.SeatKey, time.Now())
	latest := name == "" || s.claim(name, at, room, "moved")           // first: a key from an older claim brings nothing back
	if room == nil && seat >= 0 && latest && len(s.rooms) < maxRooms { // ours, from before a restart
		room = s.newRoom(hello.Token)
		room.accounts = name != ""
		room.revive()
		s.rooms[hello.Token] = room
	}
	c, code := &client{out: make(chan []byte, 512), drop: cancel}, "gone"
	if !latest {
		code = "moved"
	} else if room == nil {
		s.tally("fail "+ip, 1)
	} else if !blocked {
		code = room.join(c, hello.SeatKey, seat, name)
	}
	s.mu.Unlock()
	if code != "" {
		if code == "later" { // hang up without a word: the page tries again
			return
		}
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
				if err = conn.Ping(wctx); err == nil { // a page can't see pings: tell it the line is alive
					err = conn.Write(wctx, websocket.MessageText, encode(message{T: "beat"}))
				}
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
		if json.Unmarshal(data, &m) != nil || (m.T != "snap" && m.T != "restore" && len(data) > maxMessage) || len(m.State) > maxSnapshot {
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
	keyFile := flag.String("key-file", "", "keeps the key that lets battles survive a restart; made if missing (or set COOP_KEY)")
	node := flag.String("node", "node", "Node program that referees duels (referee.js)")
	most := flag.Int("duels", 6, "duels at once; each needs up to 140 MB")
	export := flag.String("export", "", "write the game as static files to this folder, and stop")
	battles := flag.String("battles", "", "with -export: the address of the co-op server, if the page has another")
	flag.Parse()
	key, err := signingKey(*keyFile)
	if err != nil {
		log.Fatal(err)
	}
	s, err := newServer(*root, *battles, key)
	if err != nil {
		log.Fatal(err)
	}
	if *export != "" {
		if err := s.export(*root, *export); err != nil {
			log.Fatal(err)
		}
		return
	}
	s.ipHeader, s.duels.node, s.duels.max = *ipHeader, *node, int32(*most)
	go func() {
		for now := range time.Tick(10 * time.Second) {
			s.sweep(now)
		}
	}()
	log.Printf("Iron Hunger co-op, build %s; restart after changing the game", s.build)
	for _, a := range reachable(*addr) {
		log.Printf("  http://%s", a)
	}
	web := &http.Server{Addr: *addr, Handler: s.handler(), ReadHeaderTimeout: 10 * time.Second}
	if err := web.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
