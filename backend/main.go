package main

import (
	"compress/gzip"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/coder/websocket"
)

const capacity = 1000
const hold = 120 * time.Second

type State struct {
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
	Z     float64 `json:"z"`
	A     float64 `json:"a"`
	Model string  `json:"model"`
	Speed float64 `json:"speed,omitempty"`
	Steer float64 `json:"steer,omitempty"`
	Spin  float64 `json:"spin,omitempty"`
	Pitch float64 `json:"pitch,omitempty"`
	Roll  float64 `json:"roll,omitempty"`
	Yaw   float64 `json:"yaw,omitempty"`
}
type Peer struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	stamp int64
	State
}
type client struct {
	Peer
	trafficClient
	voicePosition
	carryClient
	combatant
	life                           *lifeState
	profileToken                   string
	profileTaken                   bool
	token                          string
	conn                           *websocket.Conn
	out                            chan []byte
	until                          time.Time
	active, ready                  bool
	binary                         bool
	muted                          map[string]bool
	known                          map[string]string
	lastMap                        time.Time
	lastRanks                      time.Time
	lastPedestrian                 [14]pedestrianHit
	resume                         *lifePoint
	lastGesture, lastPrank         time.Time
	travelCredit                   float64
	lastVoice, lastMusic, lastText time.Time
}
type world struct {
	sync.Mutex
	trafficWorld
	spirit     *haunting
	nextRitual time.Time
	voiceGrid  map[[2]int]map[*client]struct{}
	progress   *progressJournal
	origins    []string
	members    map[string]*client
	queue      []*client
	used       int
}

func key() string {
	var b [20]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(b[:])
}
func send(c *client, msg any) bool {
	b, _ := json.Marshal(msg)
	select {
	case c.out <- b:
		return true
	default:
		return false
	}
}

func validName(name string) bool {
	if utf8.RuneCountInString(name) > 20 || strings.TrimSpace(name) != name {
		return false
	}
	letter := false
	for _, r := range name {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			letter = true
		} else if !unicode.IsMark(r) && !strings.ContainsRune(" ._-", r) {
			return false
		}
	}
	return letter
}

// A live socket and its reconnect hold share one admission. Only the current
// socket can release the place, including when an older socket closes late.
func (w *world) admit(now time.Time) {
	for id, c := range w.members {
		if c.conn == nil && !now.Before(c.until) {
			delete(w.members, id)
			w.used--
		}
	}
	for w.used < capacity && len(w.queue) > 0 {
		c := w.queue[0]
		w.queue = w.queue[1:]
		c.active = true
		w.used++
		send(c, c.welcome())
	}
}
func (w *world) join(conn *websocket.Conn, token, name string, now time.Time, enableLife bool, profileToken string) *client {
	w.admit(now)
	privateToken := ""
	profileTaken := false
	if enableLife && w.progress != nil && validProfileToken(profileToken) {
		privateToken = profileToken
		for _, other := range w.members {
			if other.profileToken != privateToken {
				continue
			}
			if other.conn == nil && other.active && now.Before(other.until) {
				token = other.token
			} else {
				profileTaken = true
			}
			break
		}
	}
	if old := w.members[token]; old != nil && old.active && old.conn == nil && now.Before(old.until) {
		old.conn = conn
		old.out = make(chan []byte, 8)
		old.known = nil
		if validName(name) {
			old.Name = name
		}
		w.addTravel(old, 0)
		old.until = time.Time{}
		if enableLife && old.life == nil && !profileTaken {
			w.openLifeProfile(old, privateToken)
		}
		old.profileTaken = profileTaken && old.life == nil
		if old.life != nil {
			old.life.WantedNearby = nil
		}
		if old.expiringLift(now) {
			old.reserveLiftRefund()
		}
		send(old, old.welcome())
		return old
	}
	c := &client{Peer: Peer{ID: key()[:8]}, token: key(), conn: conn, out: make(chan []byte, 8), muted: map[string]bool{}}
	c.profileTaken = profileTaken
	if enableLife && !profileTaken {
		w.openLifeProfile(c, privateToken)
	}
	if !validName(name) {
		name = "Driver " + c.ID[:4]
	}
	c.Name = name
	w.addTravel(c, 0)
	w.members[c.token] = c
	w.queue = append(w.queue, c)
	w.admit(now)
	return c
}
func (w *world) leave(c *client, now time.Time, intent bool) {
	// A private return point is a convenience only. Never credit a jump
	// or restore a restraint, bus trip or a passenger's transient position.
	if c.ready && c.life != nil && c.life.spawn == nil && c.life.Ticket == nil && c.riding == "" && (c.carry == nil || c.carry.target != c) {
		c.resume = &lifePoint{c.X, c.Z}
		if s, id := w.progress, c.profileToken; s != nil && id != "" {
			profile := s.accounts[id]
			if profile.Vehicle == "" {
				profile = c.life.progressProfile()
			}
			profile.Return = c.resume
			s.accounts[id], s.pending[id] = profile, profile
		}
	}
	w.endCarry(c, "release", now)
	w.emptySeats(c, now)
	c.carryClient = carryClient{}
	if w.progress != nil && c.profileToken != "" {
		w.progress.flushDistance()
	}
	w.removeVoicePosition(c)
	c.trafficClient = trafficClient{}
	c.conn = nil
	c.ready = false
	if c.active && !intent {
		c.until = now.Add(hold)
		return
	}
	if c.active {
		w.used--
	} else {
		for i, e := range w.queue {
			if c == e {
				w.queue = append(w.queue[:i], w.queue[i+1:]...)
				break
			}
		}
	}
	delete(w.members, c.token)
	w.admit(now)
}
func dist(a, b *client) float64 { x, z := a.X-b.X, a.Z-b.Z; return x*x + z*z }

var models = []string{"gt", "time", "coast", "walk", "bus", "taxi", "van", "suv", "sedan", "truck",
	"sundown", "lagoon", "kaveri", "monsoon", "scarlet", "pepper", "coconut", "backwater", "neelam", "firefly",
	"thumba", "ponmudi", "periyar", "anila", "kadal", "nilgiri", "mini", "banyan", "mango", "swiftlet", "malabar", "vembanad", "kovalam", "mala", "pulse", "pearl"}

func modelIndex(name string) int {
	for i, m := range models {
		if m == name {
			return i
		}
	}
	return -1
}

// Each snapshot is independently decodable after packet loss or rejoining.
// The six raw ID bytes expand back to the existing eight-character chat ID.
func snapshot(now time.Time, online int, peers []Peer) []byte {
	return motionSnapshot(now, online, peers, false)
}
func motionSnapshot(now time.Time, online int, peers []Peer, timed bool) []byte {
	stride, version := 28, byte(1)
	if timed {
		stride, version = 30, 2
	}
	buf := make([]byte, 8+stride*len(peers))
	buf[0], buf[1] = version, byte(len(peers))
	le := binary.LittleEndian
	le.PutUint16(buf[2:], uint16(online))
	le.PutUint32(buf[4:], uint32(now.UnixMilli()))
	for i, p := range peers {
		r := buf[8+stride*i:]
		base64.RawURLEncoding.Decode(r[:6], []byte(p.ID))
		r[6] = byte(modelIndex(p.Model))
		le.PutUint32(r[7:], uint32(int32(math.Round(p.X*100))))
		le.PutUint32(r[11:], uint32(int32(math.Round(p.Z*100))))
		le.PutUint16(r[15:], uint16(math.Round((p.Y+100)*10)))
		le.PutUint16(r[17:], uint16(int16(math.Round(math.Remainder(p.A, 2*math.Pi)*10000))))
		le.PutUint16(r[19:], uint16(int16(math.Round(p.Speed*100))))
		r[21] = byte(int8(math.Round(p.Steer * 127)))
		r[22] = byte(int8(math.Round(p.Pitch * 100)))
		r[23] = byte(int8(math.Round(p.Roll * 100)))
		le.PutUint16(r[24:], uint16(int16(math.Round(math.Remainder(p.Spin, 2*math.Pi)*10000))))
		le.PutUint16(r[26:], uint16(int16(math.Round(p.Yaw*1000))))
		if timed {
			le.PutUint16(r[28:], uint16(min(65535, max(0, now.UnixMilli()-p.stamp))))
		}
	}
	return buf
}
func (w *world) frame(now time.Time) {
	w.Lock()
	defer w.Unlock()
	if s := w.progress; s != nil && !now.Before(s.nextFlush) {
		s.nextFlush = now.Add(10 * time.Second)
		s.flushDistance()
	}
	w.admit(now)
	w.stepSpirit(now)
	for i, c := range w.queue {
		send(c, map[string]any{"type": "queue", "number": i + 1})
	}
	grid := map[[2]int][]*client{}
	count := 0
	for _, c := range w.members {
		if c.active && c.conn != nil {
			if link := c.carry; link != nil && link.expired(now) {
				w.endCarry(c, "release", now)
			}
			if c.expiringLift(now) {
				c.reserveLiftRefund()
				c.lifeReport("Boarding expired. The lift fare was returned.", nil)
			} else {
				c.lifeFlush()
			}
			count++
			if c.ready {
				k := [2]int{int(math.Floor(c.X / 500)), int(math.Floor(c.Z / 500))}
				grid[k] = append(grid[k], c)
			}
		}
	}
	w.shareTraffic(now, grid)
	for cell, list := range grid {
		for _, c := range list {
			var near []*client
			for i := -1; i <= 1; i++ {
				for j := -1; j <= 1; j++ {
					for _, e := range grid[[2]int{cell[0] + i, cell[1] + j}] {
						if e != c && dist(c, e) < 250000 {
							near = append(near, e)
						}
					}
				}
			}
			w.lifeFrame(c, now, near)
			if len(near) > 99 {
				sort.Slice(near, func(i, j int) bool { return dist(c, near[i]) < dist(c, near[j]) })
				near = near[:99]
			}
			peers := make([]Peer, len(near))
			c.syncCarries(near)
			for i, e := range near {
				peers[i] = e.Peer
				if c.life == nil {
					if _, purchasedModel := lifeCars[peers[i].Model]; purchasedModel {
						peers[i].Model = "gt"
					}
				}
			}
			if c.binary {
				// Keep display names out of the 20 Hz motion records. Retry
				// updates if this client's outgoing channel was full.
				if c.known == nil || len(c.known) > 2*capacity {
					c.known = make(map[string]string)
				}
				var changed map[string]string
				for _, p := range peers {
					if c.known[p.ID] == p.Name {
						continue
					}
					if changed == nil {
						changed = make(map[string]string)
					}
					changed[p.ID] = p.Name
				}
				if len(changed) > 0 && send(c, map[string]any{"type": "names", "names": changed}) {
					for id, name := range changed {
						c.known[id] = name
					}
				}
				select {
				case c.out <- motionSnapshot(now, count, peers, c.trafficEnabled):
				default:
				}
			} else {
				send(c, map[string]any{"type": "world", "online": count, "peers": peers})
			}
		}
	}
}

type message struct {
	RoadHits     []pedestrianHit `json:"roadHits"`
	Price        int             `json:"price"`
	Revision     uint64          `json:"revision"`
	Damage       [4]uint8        `json:"damage"`
	Stamp        int64           `json:"stamp"`
	Traffic      []trafficPose   `json:"traffic"`
	Retired      []string        `json:"retired"`
	Seq          uint32          `json:"seq"`
	Ride         string          `json:"ride"`
	Type         string          `json:"type"`
	Name         string          `json:"name"`
	Token        string          `json:"token"`
	Data         string          `json:"data"`
	Life         bool            `json:"life"`
	Action       string          `json:"action"`
	Site         string          `json:"site"`
	Target       string          `json:"target"`
	Operator     string          `json:"operator"`
	ProfileToken string          `json:"profileToken"`
	Relocated    bool            `json:"relocated"`
	State
}

func (w *world) receive(c *client, m message) {
	w.Lock()
	defer w.Unlock()
	if !c.active {
		return
	}
	switch m.Type {
	case "combat":
		w.combat(c, m, time.Now())
	case "gesture":
		w.gesture(c, m, time.Now())
	case "carry":
		w.carryCommand(c, m, time.Now())
	case "life":
		if c.carry != nil && c.carry.target == c {
			if c.life != nil {
				c.lifeReport("Get free before starting an activity.", nil)
			}
			return
		}
		w.lifeCommand(c, m, time.Now())
	case "listeners":
		w.listeners(c, time.Now())
	case "clock":
		now := time.Now()
		if now.Sub(c.lastClock) >= 250*time.Millisecond {
			c.lastClock = now
			send(c, map[string]any{"type": "clock", "seq": m.Seq, "stamp": now.UnixMilli()})
		}
	case "hail", "board", "impact":
		if m.Type == "board" && c.life != nil {
			return
		}
		w.trafficAction(c, m, time.Now())
	case "traffic":
		w.acceptTraffic(c, m, time.Now())
	case "rename":
		if validName(m.Name) {
			c.Name = m.Name
			w.addTravel(c, 0)
		}
	case "leaderboard":
		if time.Since(c.lastRanks) >= time.Second {
			c.lastRanks = time.Now()
			send(c, w.leaderboard(c))
		}
	case "map":
		if !c.ready || time.Since(c.lastMap) < 900*time.Millisecond {
			return
		}
		c.lastMap = time.Now()
		// The full map needs only map coordinates and display names. It
		// never expands the set of nearby 3D models or voice recipients.
		type pin struct {
			ID   string `json:"id"`
			Name string `json:"name"`
			X    int    `json:"x"`
			Z    int    `json:"z"`
		}
		pins := make([]pin, 0, w.used)
		for _, p := range w.members {
			if p != c && p.active && p.ready && p.conn != nil {
				pins = append(pins, pin{p.ID, p.Name, int(math.Round(p.X)), int(math.Round(p.Z))})
			}
		}
		send(c, map[string]any{"type": "map", "players": pins})
	case "move":
		if m.X < -160000 || m.X > 180000 || m.Z < -345000 || m.Z > 230000 || m.Y < -100 || m.Y > 4000 || math.Abs(m.A) > 1e6 {
			return
		}
		if modelIndex(m.Model) < 0 || math.Abs(m.Speed) > 200 || math.Abs(m.Steer) > 1 || math.Abs(m.Pitch) > 1.27 || math.Abs(m.Roll) > 1.27 || math.Abs(m.Spin) > 1e6 || math.Abs(m.Yaw) > 30 {
			return
		}
		now := time.Now()
		if link := c.carry; link != nil && link.target == c {
			if !m.Relocated || link.grabbed {
				return
			}
			w.endCarry(c, "release", now)
		}
		if !c.lifeMoved(&m.State, now) {
			return
		}
		if c.passengers != ([3]*carryLink{}) && (m.Model != c.Model || m.Relocated || m.Ride != "" || !c.lifePoseFresh(now) || math.Abs(m.Y-c.Y) > 5 || math.Hypot(m.X-c.X, m.Z-c.Z) > 2+100*now.Sub(c.moved).Seconds()) {
			w.emptySeats(c, now)
		}
		if c.carry != nil && !c.canCarryTo(m, now) {
			w.endCarry(c, "release", now)
		}
		if c.profileToken != "" && !now.Before(c.travelAfter) {
			distance := c.travelStep(m, now)
			if distance > 0 && len(m.RoadHits) > 0 {
				c.checkRoadHits(m, now)
			}
			w.addTravel(c, distance)
		}
		w.updateVoicePosition(c, m.X, m.Z)
		c.noteParking(m)
		c.State = m.State
		c.ready = true
		previousMove := c.moved
		c.moved = now
		c.stamp = sampleTime(c.moved, m.Stamp)
		if c.carry != nil {
			w.followCarrier(c.carry)
		}
		for _, l := range c.passengers {
			if l != nil {
				w.followCarrier(l)
			}
		}
		canRide := c.lifeAllowsRide(m.Ride, now)
		c.riding = ""
		if car := w.fleet[m.Ride]; canRide && car != nil && car.rangeSq(c) < 20*20 && math.Abs(car.Y-c.Y) < 3 && (car.Kind == c.Model || car.Kind == "ksrtc" && c.Model == "bus" || car.Kind == "auto" && c.Model == "taxi") {
			c.riding = m.Ride
			if c.life != nil && !c.life.boardUntil.IsZero() {
				before := *c.life
				c.life.boardUntil = time.Time{}
				if !w.saveLife(lifeChange{c, before}) {
					c.riding = ""
					c.reserveLiftRefund()
					c.lifeReport("The fare could not be saved. The lift fare was returned.", nil)
				}
			}
		}
		c.drivePursuit(now, previousMove)
	case "mute":
		if len(m.Data) == 8 && len(c.muted) < capacity {
			c.muted[m.Data] = true
		}
	case "unmute":
		delete(c.muted, m.Data)
	case "voice", "music", "say":
		w.relayConversation(c, m, time.Now())
	}
}

// The websocket library always permits the current host. Only add an exact
// HTTPS origin for a separately hosted client. OriginPatterns accepts globs.
func frontendOrigins(origin string) ([]string, error) {
	if origin == "" {
		return nil, nil
	}
	u, err := url.Parse(origin)
	if err != nil || u.Hostname() == "" || origin != "https://"+u.Host || strings.ContainsAny(u.Host, "*?[]\\") {
		return nil, fmt.Errorf("KERALA_FRONTEND_ORIGIN must be an exact HTTPS origin without a path or wildcard")
	}
	return []string{origin}, nil
}

func (w *world) socket(rw http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(rw, r, &websocket.AcceptOptions{OriginPatterns: w.origins})
	if err != nil {
		return
	}
	defer conn.CloseNow()
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	conn.SetReadLimit(7000)
	timeout := time.AfterFunc(10*time.Second, func() { conn.CloseNow() })
	_, data, err := conn.Read(ctx)
	timeout.Stop()
	var m message
	if err != nil || json.Unmarshal(data, &m) != nil || m.Type != "join" {
		return
	}
	w.Lock()
	c := w.join(conn, m.Token, m.Name, time.Now(), m.Life, m.ProfileToken)
	c.trafficEnabled = m.Data == "motion-v2"
	c.binary = m.Data == "motion-v1" || c.trafficEnabled
	out := c.out
	w.Unlock()
	go func() {
		pulse := time.NewTicker(20 * time.Second)
		defer pulse.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-pulse.C:
				ping, stop := context.WithTimeout(ctx, 10*time.Second)
				err := conn.Ping(ping)
				stop()
				if err != nil {
					conn.CloseNow()
					return
				}
			case b := <-out:
				writing, stop := context.WithTimeout(ctx, 5*time.Second)
				kind := websocket.MessageText
				if len(b) > 0 && (b[0] == 1 || b[0] == 2) {
					kind = websocket.MessageBinary
				}
				err := conn.Write(writing, kind, b)
				stop()
				if err != nil {
					conn.CloseNow()
					return
				}
			}
		}
	}()
	intent := false
	defer func() {
		w.Lock()
		defer w.Unlock()
		if conn == c.conn {
			w.leave(c, time.Now(), intent)
		}
	}()
	for {
		_, data, err = conn.Read(ctx)
		if err != nil {
			return
		}
		m = message{}
		if json.Unmarshal(data, &m) != nil {
			return
		}
		if m.Type == "exit" {
			intent = true
			return
		}
		w.receive(c, m)
	}
}
func load(f string) []byte {
	b, err := os.ReadFile(f)
	if err != nil {
		log.Fatal(err)
	}
	return b
}
func serveCells(directory, dataset, route string) *os.File {
	var index map[string][2]int64
	if err := json.Unmarshal(load(filepath.Join(directory, dataset+".json")), &index); err != nil {
		log.Fatal(err)
	}
	file, err := os.Open(filepath.Join(directory, dataset+".pack"))
	if err != nil {
		log.Fatal(err)
	}
	http.HandleFunc("GET /"+route+"/{key}", func(rw http.ResponseWriter, r *http.Request) {
		k := r.PathValue("key")
		pos, ok := index[k]
		rw.Header().Set("Content-Type", "application/json")
		rw.Header().Set("Vary", "Accept-Encoding")
		rw.Header().Set("Cache-Control", "public,max-age=3600")
		if !ok {
			io.WriteString(rw, "[]")
			return
		}
		s := io.NewSectionReader(file, pos[0], pos[1])
		if strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
			rw.Header().Set("Content-Encoding", "gzip")
			io.Copy(rw, s)
		} else {
			gz, e := gzip.NewReader(s)
			if e != nil {
				http.Error(rw, "bad tile", 500)
				return
			}
			defer gz.Close()
			io.Copy(rw, gz)
		}
	})
	return file
}
func main() {
	addr := flag.String("addr", "127.0.0.1:8080", "HTTP listen address")
	worldPath := flag.String("world", "data", "directory containing world.pack and world.json")
	progressPath := flag.String("profiles", "data/player-progress.jsonl", "local gameplay progress journal, empty to disable")
	flag.Parse()
	origins, err := frontendOrigins(os.Getenv("KERALA_FRONTEND_ORIGIN"))
	if err != nil {
		log.Fatal(err)
	}
	defer serveCells(*worldPath, "world", "tiles").Close()
	if _, err := os.Stat(filepath.Join(*worldPath, "infill.json")); os.IsNotExist(err) {
		http.HandleFunc("GET /infill/{key}", func(rw http.ResponseWriter, r *http.Request) { io.WriteString(rw, "[]") })
	} else {
		defer serveCells(*worldPath, "infill", "infill").Close()
	}
	http.HandleFunc("GET /cover/{grid}", func(rw http.ResponseWriter, r *http.Request) {
		name := r.PathValue("grid")
		if !strings.HasSuffix(name, ".gz") || filepath.Base(name) != name || strings.ContainsAny(name, "/\\:") {
			http.NotFound(rw, r)
			return
		}
		rw.Header().Set("Cache-Control", "public,max-age=86400")
		rw.Header().Set("Content-Type", "application/gzip")
		http.ServeFile(rw, r, filepath.Join("data", "cover", name))
	})
	for _, f := range []string{"elevation.bin", "hospitals.json"} {
		http.HandleFunc("GET /"+f, func(rw http.ResponseWriter, r *http.Request) {
			rw.Header().Set("Cache-Control", "public,max-age=86400")
			http.ServeFile(rw, r, "data/"+f)
		})
	}
	w := &world{members: make(map[string]*client), origins: origins}
	if *progressPath != "" {
		w.progress, err = openProgressJournal(*progressPath)
		if err != nil {
			log.Fatalf("opening game progress: %v", err)
		}
		defer w.progress.file.Close()
	}
	go func() {
		for now := range time.Tick(50 * time.Millisecond) {
			w.frame(now)
		}
	}()
	http.HandleFunc("/world", w.socket)
	http.Handle("/", http.FileServer(http.Dir("../frontend/dist")))
	fmt.Println("Open http://" + *addr)
	handler := http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		rw.Header().Set("Cross-Origin-Opener-Policy", "same-origin")
		rw.Header().Set("Cross-Origin-Embedder-Policy", "require-corp")
		http.DefaultServeMux.ServeHTTP(rw, r)
	})
	log.Fatal((&http.Server{Addr: *addr, Handler: handler, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 60 * time.Second}).ListenAndServe())
}
