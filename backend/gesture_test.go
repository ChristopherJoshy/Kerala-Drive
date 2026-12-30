package main

import (
	"encoding/json"
	"path/filepath"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestPopRequiresTwoNearbyUnmutedWalkers(t *testing.T) {
	w, now := makeWorld(), time.Now()
	a, b := carryPair(t, w, now)
	m := message{Action: "pop", Target: b.ID}
	fire := func(ok bool) {
		now = now.Add(2 * time.Second)
		a.moved, b.moved = now, now
		w.gesture(a, m, now)
		if (len(b.out) > 0) != ok {
			t.Fatalf("pop delivered = %v, want %v", !ok, ok)
		}
		if ok {
			var got message
			if json.Unmarshal(<-b.out, &got) != nil || got.Target != b.ID || got.Type != "gesture" {
				t.Fatal("missing gesture")
			}
		}
	}
	a.chaos = true
	fire(false)
	b.chaos = true
	b.Y = 10
	fire(false)
	b.Y = 0
	b.muted[a.ID] = true
	fire(false)
	delete(b.muted, a.ID)
	fire(true)
	fire(false)
	fire(true)
}

func TestLeaveAndRestartReturnsOnlyTheOwnerToTheirPreviousArea(t *testing.T) {
	path := filepath.Join(t.TempDir(), "resume.jsonl")
	w, now := makeWorld(), time.Now()
	store, err := openProgressJournal(path)
	if err != nil {
		t.Fatal(err)
	}
	w.progress = store
	c := lifeDriver(t, w, now)
	positionLife(c, lifeSites["kollam-dealer"], "walk", now)
	w.leave(c, now, true)
	if err = store.file.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = openProgressJournal(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.file.Close()
	w = makeWorld()
	w.progress = store
	back := w.join(new(websocket.Conn), "", c.Name, now, true, c.profileToken)
	other := w.join(new(websocket.Conn), "", c.Name, now, true, "")
	if back.resume == nil || back.resume.X != c.X || back.resume.Z != c.Z || other.resume != nil || back.life.spawn != nil || store.accounts[c.profileToken].Metres != 0 {
		t.Fatal("return hint changed the spawn guard, distance or another player's position")
	}
}
