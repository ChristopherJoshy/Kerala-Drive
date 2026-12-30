package main

import (
	"math"
	"testing"
	"time"
)

func TestDuels(t *testing.T) {
	now, w := time.Now(), makeWorld()
	a, b := carryPair(t, w, now)
	a.A = math.Pi / 2
	w.receive(a, message{Type: "move", State: a.State})
	b.X = 10
	w.receive(b, message{Type: "move", State: b.State})
	fire := message{Action: "fire", State: State{X: 25, Y: 1.55}}
	w.combat(a, fire, now)
	if b.health(now) != 100 {
		t.Fatal("opt in required")
	}
	a.duels = true
	b.duels = true
	w.combat(a, message{Action: "fire", State: State{X: 55}}, now.Add(200*time.Millisecond))
	w.combat(a, message{Action: "fire", State: State{X: -10}}, now.Add(200*time.Millisecond))
	if a.used != 1 {
		t.Fatal("overrange or behind")
	}
	w.combat(a, message{Action: "fire", State: State{X: 6, Y: 1.55}}, now.Add(210*time.Millisecond))
	if b.health(now) != 100 {
		t.Fatal("shot hit past supplied cover")
	}
	for i := 0; i < 4; i++ {
		at := now.Add(time.Duration(425+i*210) * time.Millisecond)
		w.combat(a, fire, at)
		w.combat(a, fire, at)
		if b.health(at) != 75-i*25 {
			t.Fatal("wrong health or fire rate", b.wounds)
		}
	}
	if b.canFight(now.Add(time.Second)) {
		t.Fatal("downed player shooting")
	}
	later := now.Add(3 * time.Second)
	a.moved = later
	b.moved = later
	if b.health(later) != 100 {
		t.Fatal("health did not reset")
	}
	w.combat(a, fire, later)
	if b.wounds != 0 {
		t.Fatal("spawn protection")
	}
	w.combat(a, fire, later.Add(200*time.Millisecond))
	if a.used != 8 || a.reloadAt.IsZero() {
		t.Fatal("expected empty magazine")
	}
	w.combat(a, fire, later.Add(time.Second))
	if a.used != 8 {
		t.Fatal("shot while reloading")
	}
	a.moved = now.Add(8 * time.Second)
	b.moved = a.moved
	b.muted[a.ID] = true
	w.combat(a, fire, a.moved)
	if b.wounds != 0 || a.used != 1 {
		t.Fatal("mute or reload failed")
	}
}
