package main

import (
	"math"
	"testing"
	"time"
)

func TestTetherAndSpirit(t *testing.T) {
	w, now := makeWorld(), time.Now()
	c, p := carryPair(t, w, now)
	c.Name = "Caster"
	w.carryCommand(c, message{Action: "pickup", Target: "npc:4"}, now)
	if c.carry == nil || w.summon(c, now) == "" {
		t.Fatal("missing prerequisite")
	}
	before := c.life.Balance
	tie := message{Action: "tie", Data: "anchor", State: State{X: 30}}
	w.carryCommand(c, tie, now)
	if c.carry.tied || c.life.Balance != before {
		t.Fatal("remote anchor")
	}
	tie.X = 2
	w.carryCommand(c, tie, now)
	w.carryCommand(c, tie, now)
	if c.carry.anchor == nil || c.life.Balance != before-100 {
		t.Fatal("anchor not charged once")
	}
	if reason := w.summon(c, now); reason != "" {
		t.Fatal(reason)
	}
	if c.carry != nil || w.spirit.Target != c.ID || w.spirit.Name != c.Name {
		t.Fatal("summon did not release and target caster")
	}
	if w.spiritHit(c, 0, 0, -20, 1, now) != 0 {
		t.Fatal("intro vulnerable")
	}
	c.wounds = 75
	for i := 1; i < 90 && w.spirit != nil && w.spirit.Target == c.ID; i++ {
		at := now.Add(time.Duration(i) * 100 * time.Millisecond)
		c.moved = at
		p.moved = at
		w.stepSpirit(at)
	}
	if w.spirit == nil || w.spirit.Target != p.ID || c.wounds != 100 || math.Abs(w.spirit.Z-p.Z+11) > .01 {
		t.Fatal("no lethal strike and warp", c.wounds, w.spirit)
	}
	// The same fire rate, ammo and cover tests as a duel also apply here.
	at := p.moved
	w.combat(p, message{Action: "fire", State: State{X: p.X, Y: p.Y + 1, Z: p.Z - 2}}, at)
	if w.spirit.HP != 100 {
		t.Fatal("shot through cover")
	}
	for i := 1; i <= 10; i++ {
		at = at.Add(350 * time.Millisecond)
		if i == 8 {
			at = at.Add(1500 * time.Millisecond)
		}
		p.moved = at
		w.combat(p, message{Action: "fire", State: State{X: p.X, Y: p.Y + 1, Z: p.Z - 14}}, at)
	}
	if w.spirit != nil || !w.nextRitual.After(at) {
		t.Fatal("spirit survived or missing cooldown")
	}
}

func TestThreeRidersSeparateSeatsAndDisconnect(t *testing.T) {
	w, now := makeWorld(), time.Now()
	driver, rider := carryPair(t, w, now)
	driver.Model = driver.life.Vehicle
	riders := []*client{rider}
	for i := 1; i <= 3; i++ {
		p := lifeDriver(t, w, now)
		p.ready = true
		p.Model = "walk"
		p.X = 1
		riders = append(riders, p)
	}
	for i, p := range riders {
		now = now.Add(2100 * time.Millisecond)
		driver.moved = now
		p.moved = now
		w.carryCommand(driver, message{Action: "offer", Target: p.ID}, now)
		w.carryCommand(p, message{Action: "accept", Target: driver.ID}, now)
		if i < 3 && (p.carry == nil || p.carry.slot != i+1) {
			t.Fatal("missing seat", i)
		}
		if i == 3 && p.carry != nil {
			t.Fatal("overbooked")
		}
	}
	if len(driver.seenCarries) != 3 {
		t.Fatal("missing rider tags")
	}
	w.carryCommand(riders[1], message{Action: "release"}, now)
	if driver.openSeat() != 2 || len(driver.seenCarries) != 2 || riders[2].carry == nil || riders[0].carry == nil {
		t.Fatal("wrong rider left")
	}
	w.emptySeats(driver, now)
	if len(driver.seenCarries) != 0 || riders[2].carry != nil || riders[0].carry != nil {
		t.Fatal("stale seats")
	}
}

func TestRequestCarryPunchAndWindowHit(t *testing.T) {
	w, now := makeWorld(), time.Now()
	a, b := carryPair(t, w, now)
	w.carryCommand(a, message{Action: "request", Target: b.ID}, now)
	w.carryCommand(b, message{Action: "accept", Target: a.ID}, now)
	if a.carry == nil || a.carry.carrier != b {
		t.Fatal("request should lift sender")
	}
	w.endCarry(a, "release", now)
	a.duels = true
	b.duels = true
	a.A = math.Pi / 2
	a.X = 0
	b.X = 1.3
	w.updateVoicePosition(a, a.X, a.Z)
	w.updateVoicePosition(b, b.X, b.Z)
	for i := 0; i < 2; i++ {
		w.combat(a, message{Action: "punch", State: State{Speed: 9}}, now)
	}
	if b.wounds != 18 {
		t.Fatal("punch rate", b.wounds)
	}
	b.Model = b.life.Vehicle
	b.X = 8
	w.combat(a, message{Action: "fire", State: State{X: 10, Y: 1.2}}, now.Add(time.Second))
	if b.wounds != 43 {
		t.Fatal("driver immune", b.wounds)
	}
}

func TestPassengerWindowRespectsMuteAndReleasesOnDefeat(t *testing.T) {
	w, now := makeWorld(), time.Now()
	driver, rider := carryPair(t, w, now)
	driver.Model = driver.life.Vehicle
	w.startCarry(&carryLink{carrier: driver, target: rider, seat: true}, now)
	shooter := lifeDriver(t, w, now)
	shooter.ready, shooter.Model, shooter.X, shooter.Z = true, "walk", rider.X, 6
	for _, p := range []*client{shooter, rider, driver} {
		p.duels, p.moved = true, now
		w.updateVoicePosition(p, p.X, p.Z)
	}
	shot := message{Action: "fire", State: State{X: rider.X, Y: 1.25, Z: -2}}
	rider.muted = map[string]bool{shooter.ID: true}
	w.combat(shooter, shot, now)
	if rider.wounds != 0 || driver.wounds != 0 {
		t.Fatal("muted rider or adjacent seat took damage")
	}
	delete(rider.muted, shooter.ID)
	for i := 1; i <= 4; i++ {
		w.combat(shooter, shot, now.Add(time.Duration(i)*230*time.Millisecond))
		if rider.wounds != i*25 || driver.wounds != 0 {
			t.Fatal("wrong seat or damage", rider.wounds, driver.wounds)
		}
	}
	if rider.carry != nil || driver.openSeat() != 1 {
		t.Fatal("downed passenger still occupying seat")
	}
}
