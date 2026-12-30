package main

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestFrontendOrigins(t *testing.T) {
	for _, value := range []string{"http://client.example", "https://*.vercel.app", "https://[ab].example", "https://a.example/", "https://user@b.example", "https://", "https://example.com?q=1"} {
		if _, err := frontendOrigins(value); err == nil {
			t.Errorf("accepted invalid origin %q", value)
		}
	}
	const client = "https://client.example"
	for _, setting := range []string{"", client} {
		w := makeWorld()
		var err error
		w.origins, err = frontendOrigins(setting)
		if err != nil {
			t.Fatal(err)
		}
		s := httptest.NewServer(http.HandlerFunc(w.socket))
		defer s.Close()
		for _, origin := range []string{s.URL, client, "https://client.example.other", "http://client.example"} {
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			c, res, err := websocket.Dial(ctx, s.URL, &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {origin}}})
			cancel()
			if c != nil {
				c.CloseNow()
			}
			if origin == s.URL || origin == setting {
				if err != nil {
					t.Errorf("origin %q should connect with setting %q: %v", origin, setting, err)
				}
			} else if err == nil || res == nil || res.StatusCode != http.StatusForbidden {
				t.Errorf("expected forbidden for %q with setting %q, got %v", origin, setting, err)
			}
		}
	}
}

func TestMotionSnapshot(t *testing.T) {
	p := Peer{ID: "AAECAwQF", State: State{
		Model: "bus", X: 44226.4, Z: -61470, Y: 9.5, A: 2.022, Speed: -3.25,
		Steer: 1, Pitch: -.08, Roll: .12, Spin: 1.2, Yaw: -.23,
	}}
	// Same wire sample as the browser decoder test.
	const wire = "0101e80387d6120000010203040504f07b43004834a2ff4704fc4ebbfe7ff80ce02e1aff"
	got := snapshot(time.UnixMilli(1234567), capacity, []Peer{p})
	if hex.EncodeToString(got) != wire {
		t.Fatalf("unexpected motion snapshot %x", got)
	}
	p.stamp = 1234567 - 143
	timed := motionSnapshot(time.UnixMilli(1234567), capacity, []Peer{p}, true)
	if hex.EncodeToString(timed) != "02"+wire[2:]+"8f00" {
		t.Fatalf("unexpected timed motion snapshot %x", timed)
	}
}

func makeWorld() *world { return &world{members: make(map[string]*client)} }
func add(w *world, now time.Time) *client {
	c := w.join(new(websocket.Conn), "", "Driver", now, false, "")
	<-c.out
	return c
}

func TestCapacityQueueAndReconnect(t *testing.T) {
	w := makeWorld()
	now := time.Now()
	var wg sync.WaitGroup
	for i := 0; i < capacity+3; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			w.Lock()
			defer w.Unlock()
			w.join(new(websocket.Conn), "", "Driver", now, false, "")
		}()
	}
	wg.Wait()
	if w.used != 1000 || len(w.queue) != 3 {
		t.Fatalf("used %d queued %d", w.used, len(w.queue))
	}
	var active *client
	for _, c := range w.members {
		if c.active {
			active = c
			break
		}
	}
	first, last := w.queue[0], w.queue[2]
	w.leave(w.queue[1], now, true)
	w.leave(active, now, false)
	w.admit(now.Add(119 * time.Second))
	if first.active {
		t.Fatal("reassigned a held place")
	}
	back := w.join(new(websocket.Conn), active.token, "Driver", now.Add(119*time.Second), false, "")
	if back != active || w.used != capacity || back.ready {
		t.Fatal("reconnect lost identity or retained pose")
	}
	w.leave(back, now, false)
	w.admit(now.Add(120 * time.Second))
	if !first.active || last.active || w.used != capacity {
		t.Fatal("wrong promotion on expiry")
	}
	w.leave(first, now, true)
	if !last.active || len(w.queue) != 0 || w.used != capacity {
		t.Fatal("wrong promotion on exit")
	}
}

func TestNearestPlayers(t *testing.T) {
	w := makeWorld()
	now := time.Now()
	me := add(w, now)
	me.X = 499
	me.ready = true
	for i := 1; i <= 115; i++ {
		c := add(w, now)
		c.X = me.X + float64(i)
		c.ready = true
	}
	far := add(w, now)
	far.ready = true
	far.X = 999
	w.frame(now)
	var packet struct {
		Online int
		Peers  []Peer
	}
	if err := json.Unmarshal(<-me.out, &packet); err != nil {
		t.Fatal(err)
	}
	if len(packet.Peers) != 99 || packet.Online != 117 {
		t.Fatal("incorrect meet capacity")
	}
	for _, p := range packet.Peers {
		if p.X < 500 || p.X > 598 {
			t.Fatal("wrong nearest peers")
		}
	}
}

func TestNamesAndMap(t *testing.T) {
	for _, name := range []string{"", "  ", "<script>", "A\nB", "A\u202eB", "123456789012345678901"} {
		if validName(name) {
			t.Fatalf("invalid name accepted %q", name)
		}
	}
	w := makeWorld()
	now := time.Now()
	a, b, far := add(w, now), add(w, now), add(w, now)
	a.binary = true
	for _, c := range []*client{a, b, far} {
		w.receive(c, message{Type: "move", State: State{Model: "gt"}})
	}
	far.X = 4000
	w.receive(b, message{Type: "rename", Name: "അനു 22"})
	w.receive(b, message{Type: "rename", Name: "<tag>"})
	w.frame(now)
	var names struct{ Names map[string]string }
	if err := json.Unmarshal(<-a.out, &names); err != nil || len(names.Names) != 1 || names.Names[b.ID] != "അനു 22" {
		t.Fatal("nearby name missing", err)
	}
	if len(<-a.out) != 36 {
		t.Fatal("motion format changed")
	}
	w.frame(now)
	if len(a.out) != 1 || len(<-a.out) != 36 {
		t.Fatal("unchanged names repeated")
	}
	w.receive(a, message{Type: "map"})
	w.receive(a, message{Type: "map"})
	var chart struct{ Players []Peer }
	if len(a.out) != 1 {
		t.Fatal("map request was not throttled")
	}
	if err := json.Unmarshal(<-a.out, &chart); err != nil || len(chart.Players) != 2 {
		t.Fatal("map must include distant players", err)
	}
	w.leave(far, now, false)
	a.lastMap = time.Time{}
	w.receive(a, message{Type: "map"})
	if err := json.Unmarshal(<-a.out, &chart); err != nil || len(chart.Players) != 1 || chart.Players[0].ID != b.ID {
		t.Fatal("disconnected player on map", err)
	}
}

func TestProximityAndMute(t *testing.T) {
	w := makeWorld()
	now := time.Now()
	a, b, c := add(w, now), add(w, now), add(w, now)
	for _, p := range []*client{a, b, c} {
		w.receive(p, message{Type: "move", State: State{Model: "gt"}})
	}
	w.receive(b, message{Type: "move", State: State{X: 750, Model: "gt"}})
	w.receive(c, message{Type: "move", State: State{X: 1500, Model: "gt"}})
	w.receive(a, message{Type: "voice", Data: "invalid@@"})
	if len(b.out) > 0 {
		t.Fatal("invalid audio forwarded")
	}
	w.receive(a, message{Type: "voice", Data: "gICA"})
	if len(b.out) != 1 || len(c.out) != 0 || len(a.out) != 0 {
		t.Fatal("incorrect voice recipients")
	}
	var voice struct{ Gain float64 }
	if err := json.Unmarshal(<-b.out, &voice); err != nil || voice.Gain != .5 {
		t.Fatal("incorrect attenuation")
	}
	w.receive(b, message{Type: "move", State: State{X: 12.5, Model: "gt"}})
	w.receive(c, message{Type: "move", State: State{X: 25, Model: "gt"}})
	w.receive(a, message{Type: "say", Data: "Hello"})
	if len(b.out) != 1 {
		t.Fatal("continuous voice blocked text")
	}
	<-b.out
	w.receive(c, message{Type: "move", State: State{X: 1501, Model: "gt"}})
	w.receive(a, message{Type: "say", Data: "Flood"})
	w.receive(a, message{Type: "voice", Data: "gICA"})
	if len(b.out) != 0 {
		t.Fatal("voice or text rate limit ignored")
	}
	w.receive(b, message{Type: "mute", Data: a.ID})
	a.lastText, a.lastVoice = time.Time{}, time.Time{}
	w.receive(a, message{Type: "say", Data: "Muted"})
	w.receive(a, message{Type: "voice", Data: "gICA"})
	if len(b.out) > 0 || len(c.out) > 0 {
		t.Fatal("mute or range violated")
	}
	w.receive(b, message{Type: "unmute", Data: a.ID})
	a.lastVoice = time.Time{}
	w.receive(a, message{Type: "voice", Data: "gICA"})
	if len(b.out) != 1 || len(c.out) > 0 {
		t.Fatal("unmute or range violated")
	}
	w.receive(a, message{Type: "move", State: State{X: 20000000, Model: "gt"}})
	if a.X != 0 {
		t.Fatal("invalid move accepted")
	}
}
