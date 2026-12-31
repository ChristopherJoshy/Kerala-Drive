package main

import (
	"math"
	"path/filepath"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func carryPair(t *testing.T, w *world, now time.Time) (*client, *client) {
	t.Helper()
	a, b := lifeDriver(t, w, now), lifeDriver(t, w, now)
	a.ready, b.ready = true, true
	a.moved, b.moved = now, now
	a.Model, b.Model = "walk", "walk"
	b.X = 1
	return a, b
}

func agreeCarry(t *testing.T, w *world, a, b *client, now time.Time) {
	t.Helper()
	w.carryCommand(a, message{Action: "ask", Target: b.ID}, now)
	if b.invitedBy != a.ID || b.carry != nil {
		t.Fatal("expected invitation only")
	}
	w.carryCommand(b, message{Action: "accept", Target: a.ID}, now)
	if b.carry == nil || a.carry != b.carry || b.carry.carrier != a || b.X != a.X {
		t.Fatal("missing reciprocal link")
	}
}

func TestCarryRequiresFreshNearbyConsent(t *testing.T) {
	now, w := time.Now(), makeWorld()
	a, b := carryPair(t, w, now)
	w.carryCommand(b, message{Action: "accept", Target: a.ID}, now)
	if a.carry != nil {
		t.Fatal("accepted without invitation")
	}
	b.Y = 4
	w.carryCommand(a, message{Action: "ask", Target: b.ID}, now)
	if b.invitedBy != "" {
		t.Fatal("invited through another floor")
	}
	b.Y = 0
	now = now.Add(3 * time.Second)
	a.moved, b.moved = now, now
	w.carryCommand(a, message{Action: "ask", Target: b.ID}, now)
	if b.invitedBy != a.ID {
		t.Fatal("no invitation")
	}
	now = now.Add(13 * time.Second)
	a.moved, b.moved = now, now
	w.carryCommand(b, message{Action: "accept", Target: a.ID}, now)
	if a.carry != nil {
		t.Fatal("accepted expired invitation")
	}
	w.carryCommand(a, message{Action: "ask", Target: b.ID}, now)
	b.X = 4
	w.carryCommand(b, message{Action: "accept", Target: a.ID}, now)
	if a.carry != nil {
		t.Fatal("failed to recheck distance")
	}
	b.X = 1
	now = now.Add(3 * time.Second)
	a.moved, b.moved = now, now
	w.carryCommand(a, message{Action: "ask", Target: b.ID}, now)
	w.carryCommand(b, message{Action: "release", Target: a.ID}, now)
	w.carryCommand(b, message{Action: "accept", Target: a.ID}, now)
	if a.carry != nil || b.invitedBy != "" {
		t.Fatal("declined invite reusable")
	}
}

func TestCarryAuthorityAndDistance(t *testing.T) {
	now, w := time.Now(), distanceWorld(t, filepath.Join(t.TempDir(), "progress"))
	a, b := carryPair(t, w, now)
	agreeCarry(t, w, a, b, now)
	c := lifeDriver(t, w, now)
	c.ready, c.Model, c.moved = true, "walk", now
	c.syncCarries([]*client{a, b})
	if c.seenCarries[a.ID].Action != "hold" {
		t.Fatal("observer missed active carry")
	}
	w.carryCommand(c, message{Action: "ask", Target: b.ID}, now)
	w.carryCommand(c, message{Action: "throw", Target: b.ID}, now)
	w.carryCommand(b, message{Action: "throw"}, now)
	w.carryCommand(b, message{Action: "tie"}, now)
	if b.carry == nil || b.carry.tied || b.invitedBy != "" {
		t.Fatal("unauthorized action")
	}
	w.receive(b, message{Type: "move", State: State{Model: "walk", X: 90, Speed: 4}})
	if b.X != a.X {
		t.Fatal("passenger drove independently")
	}
	a.moved = time.Now().Add(-time.Second)
	w.receive(a, message{Type: "move", State: State{Model: "walk", X: 5, Speed: 5}})
	if b.X != 5 || w.leaderboard(a).Self.Metres != 5 || w.leaderboard(b).Self.Metres != 0 {
		t.Fatal("bad carry travel credit")
	}
	w.carryCommand(a, message{Action: "throw"}, time.Now())
	if a.carry != nil || b.carry != nil || len(c.seenCarries) != 0 {
		t.Fatal("throw failed to remove link")
	}
	b.moved = time.Now().Add(-time.Second)
	w.receive(b, message{Type: "move", State: State{Model: "walk", X: 9, Speed: 6}})
	if w.leaderboard(b).Self.Metres != 0 {
		t.Fatal("free distance for throw")
	}
}

func TestCarryParkEnterDriveAndEscape(t *testing.T) {
	now, w := time.Now(), makeWorld()
	a, b := carryPair(t, w, now)
	a.State = State{Model: "sundown", X: 1}
	w.receive(a, message{Type: "move", State: State{Model: "walk"}})
	if !a.activeCarNearby() {
		t.Fatal("failed to remember parked car")
	}
	agreeCarry(t, w, a, b, time.Now())
	tie := func() { w.carryCommand(a, message{Action: "tie"}, time.Now()) }
	a.parked.Model = "mini"
	tie()
	a.parked.Model = "sundown"
	a.parked.X = 6
	tie()
	if a.carry.tied {
		t.Fatal("allowed distant or unowned car")
	}
	a.parked.X = 1
	tie()
	if !a.carry.tied || b.X != 1 || b.seenCarries[a.ID].Parked == nil {
		t.Fatal("no attachment on parked car")
	}
	w.receive(a, message{Type: "move", State: State{Model: "sundown", X: 1}})
	b.syncCarries([]*client{a})
	if b.seenCarries[a.ID].Parked != nil {
		t.Fatal("stale parked car")
	}
	a.moved = time.Now().Add(-time.Second)
	w.receive(a, message{Type: "move", State: State{Model: "sundown", X: 18, Speed: 17}})
	if b.X != 18 || b.carry == nil {
		t.Fatal("passenger did not follow car")
	}
	w.carryCommand(b, message{Action: "release"}, time.Now())
	if a.carry != nil || b.carry != nil {
		t.Fatal("passenger cannot leave")
	}
}

func TestCarryCleanup(t *testing.T) {
	for _, reason := range []string{"warp", "disconnect", "timeout"} {
		t.Run(reason, func(t *testing.T) {
			now, w := time.Now(), makeWorld()
			a, b := carryPair(t, w, now)
			agreeCarry(t, w, a, b, now)
			switch reason {
			case "warp":
				w.receive(a, message{Type: "move", State: State{Model: "walk", X: 200}})
				if b.X > 5 {
					t.Fatal("warp dragged passenger")
				}
			case "disconnect":
				w.leave(a, now, false)
				back := w.join(new(websocket.Conn), a.token, "Back", now.Add(time.Second), true, a.profileToken)
				if back != a || back.carry != nil {
					t.Fatal("restored stale link")
				}
			case "timeout":
				w.frame(now.Add(2 * time.Second))
			}
			if a.carry != nil || b.carry != nil {
				t.Fatal("stale carry after", reason)
			}
		})
	}
}

func TestKidnapFirstGrabEscapeAndFee(t *testing.T) {
	now, w := time.Now(), distanceWorld(t, filepath.Join(t.TempDir(), "progress"))
	a, b := carryPair(t, w, now)
	c := lifeDriver(t, w, now)
	c.ready, c.Model, c.moved = true, "walk", now
	for _, p := range []*client{a, b, c} {
		w.carryCommand(p, message{Action: "chaos", Data: "on"}, now)
	}
	a.parked = &State{Model: a.life.Vehicle}
	w.carryCommand(a, message{Action: "ask", Target: b.ID}, now)
	w.carryCommand(c, message{Action: "ask", Target: b.ID}, now)
	if b.carry == nil || b.carry.carrier != a || !b.carry.grabbed || c.carry != nil {
		t.Fatal("first grab lost")
	}
	w.carryCommand(b, message{Action: "release"}, now)
	if b.carry == nil {
		t.Fatal("skipped rope game")
	}
	before := a.life.Balance
	for range 2 {
		w.carryCommand(a, message{Action: "tie"}, now)
	}
	if !a.carry.tied || a.life.Balance != before-100 || w.progress.accounts[a.profileToken].Balance != before-100 {
		t.Fatal("strap must be charged exactly once")
	}
	for i, k := range "ADDA" {
		now = now.Add(200 * time.Millisecond)
		w.carryCommand(b, message{Action: "knot", Seq: uint32(i), Data: string(k)}, now)
		if i < 3 && (b.carry == nil || b.carry.knot != i+1) {
			t.Fatal("invalid rope step")
		}
	}
	if b.carry != nil || a.carry != nil || b.safeUntil.Before(now) {
		t.Fatal("rope did not break")
	}
}

func TestCarryNPCReservationAndInsufficientFunds(t *testing.T) {
	now, w := time.Now(), makeWorld()
	a, b := carryPair(t, w, now)
	m := message{Action: "pickup", Target: "npc:43"}
	w.carryCommand(a, m, now)
	w.carryCommand(b, m, now)
	if a.carry == nil || b.carry != nil {
		t.Fatal("duplicate animal pickup")
	}
	a.life.Balance = 99
	a.parked = &State{Model: a.life.Vehicle}
	w.carryCommand(a, message{Action: "tie"}, now)
	if a.carry.tied || a.life.Balance != 99 {
		t.Fatal("charged without funds")
	}
	w.carryCommand(a, message{Action: "throw", State: State{Speed: 100}}, now)
	if a.carry != nil {
		t.Fatal("npc stuck")
	}
	w.carryCommand(b, m, now)
	if b.carry == nil {
		t.Fatal("npc reservation leaked")
	}
	w.leave(b, now, false)
}

func TestOfferRide(t *testing.T) {
	now, w := time.Now(), makeWorld()
	a, b := carryPair(t, w, now)
	a.Model = a.life.Vehicle
	a.Speed = 12
	offer := message{Action: "offer", Target: b.ID}
	w.carryCommand(a, offer, now)
	if b.invitedBy != "" {
		t.Fatal("moving car offered ride")
	}
	a.Speed = 0
	w.carryCommand(a, offer, now)
	if !b.rideOffer || b.carry != nil {
		t.Fatal("missing ride invitation")
	}
	w.carryCommand(b, message{Action: "accept", Target: a.ID}, now)
	if b.carry == nil || !b.carry.seat {
		t.Fatal("ride failed")
	}
	a.moved = now.Add(-time.Second)
	w.receive(a, message{Type: "move", State: State{Model: a.Model, X: 17, Speed: 19}})
	if math.Abs(b.X-(17-.42)) > .001 {
		t.Fatal("passenger stayed behind")
	}
	w.carryCommand(b, message{Action: "release"}, time.Now())
	if a.carry != nil || b.carry != nil {
		t.Fatal("cannot exit ride")
	}
}
