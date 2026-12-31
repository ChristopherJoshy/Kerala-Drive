package main

import (
	"encoding/json"
	"path/filepath"
	"testing"
	"time"
)

func TestPursuitSpeedingAndOptOut(t *testing.T) {
	w, now := makeWorld(), time.Now()
	c := lifeDriver(t, w, now)
	c.Model, c.Speed = "sundown", 40
	if !c.life.Pursuits {
		t.Fatal("traffic enforcement was disabled for new profiles")
	}
	for i := 0; i <= 26; i++ {
		c.drivePursuit(now.Add(time.Duration(i)*200*time.Millisecond), now.Add(time.Duration(i-1)*200*time.Millisecond))
	}
	if !c.life.Wanted {
		t.Fatal("sustained speeding did not trigger a pursuit")
	}
	c.togglePursuits()
	if c.life.Pursuits || c.life.Wanted {
		t.Fatal("free roam opt-out kept the enforcement pursuit active")
	}
	c.togglePursuits()
	c.life.Mission = &lifeMission{Kind: "pizza"}
	for i := 0; i <= 26; i++ {
		c.drivePursuit(now.Add(time.Duration(i)*200*time.Millisecond), now.Add(time.Duration(i-1)*200*time.Millisecond))
	}
	if c.life.Wanted {
		t.Fatal("enforcement interrupted an active job")
	}
}

func TestPursuitChecksLeavingTheScene(t *testing.T) {
	w, now := makeWorld(), time.Now()
	c := lifeDriver(t, w, now)
	c.Model, c.Speed = "sundown", 15
	c.life.lastDriving = now
	w.notePursuitContact(c, "unknown", now)
	if !c.life.incident.at.IsZero() {
		t.Fatal("unverified fleet collision accepted")
	}
	w.notePursuitContact(c, "", now)
	c.Speed = 0
	c.drivePursuit(now.Add(2*time.Second), now)
	if c.life.Wanted || !c.life.incident.at.IsZero() {
		t.Fatal("a player who stopped became wanted")
	}
	c.life.lastDriving = now.Add(3 * time.Second)
	w.notePursuitContact(c, "", now.Add(3*time.Second))
	c.X, c.Speed = 21, 10
	c.drivePursuit(now.Add(6*time.Second), now.Add(5*time.Second))
	if !c.life.Wanted {
		t.Fatal("leaving the collision did not trigger a pursuit")
	}
}

func TestNPCPursuitArrestChecksSamplesAndStops(t *testing.T) {
	w, now := distanceWorld(t, filepath.Join(t.TempDir(), "profiles")), time.Now()
	c := lifeDriver(t, w, now)
	station := lifeSites["kottayam-police"]
	positionLife(c, station, "sundown", now)
	c.lifeWanted(now)
	update := func(offset time.Duration, x, y float64) {
		t := now.Add(offset)
		c.moved = t
		w.samplePolice(c, message{State: State{X: station.X + x, Y: y, Z: station.Z}}, t)
	}
	update(0, 1, 0)
	if !c.life.policeCar.at.IsZero() {
		t.Fatal("police spawned inside the arrest box")
	}
	update(time.Second, 40, 0)
	update(1100*time.Millisecond, 3, 0)
	if c.life.policeCar.x != station.X+40 {
		t.Fatal("police unit accepted an implausible jump")
	}
	update(1500*time.Millisecond, 18, 0)
	update(1750*time.Millisecond, 6, 0)
	for i := 0; i < 8; i++ {
		update(2*time.Second+time.Duration(i)*250*time.Millisecond, 6, 0)
	}
	if c.life.Wanted || c.life.spawn == nil || c.life.Balance != lifeStartingBalance-300 {
		t.Fatal("arrest did not occur after a valid stopped encounter")
	}
	if b := w.leaderboard(c); b.Caught.Self.Score != 1 || len(b.Arrests.Top) != 0 {
		t.Fatal("NPC detention must count once for the suspect alone")
	}
}

func TestPursuitBackupAndEscapeRequireValidLiveSeparation(t *testing.T) {
	w, now := makeWorld(), time.Now()
	c := lifeDriver(t, w, now)
	station := lifeSites["kottayam-police"]
	positionLife(c, station, "sundown", now)
	c.Speed = 12
	c.lifeWanted(now)
	sample := func(at time.Time, unit string, offset float64) {
		c.moved = at
		w.samplePolice(c, message{Target: unit, State: State{X: station.X + offset, Z: station.Z}}, at)
	}
	sample(now, "backup", 30)
	if !c.life.backup[0].at.IsZero() {
		t.Fatal("backup accepted before dispatch")
	}
	at := now.Add(23 * time.Second)
	sample(at, "lead", 40)
	w.updatePursuit(c, at)
	if c.life.Pursuit.Tier != 2 {
		t.Fatal("visible lead failed to escalate pursuit")
	}
	sample(at, "backup", 100)
	w.updatePursuit(c, at)
	if c.life.Pursuit.EscapeAt != 0 {
		t.Fatal("distant backup hid a close unit")
	}
	at = at.Add(time.Second / 2)
	sample(at, "lead", 70)
	sample(at, "backup", 100)
	at = at.Add(time.Second / 2)
	sample(at, "lead", 95)
	sample(at, "backup", 100)
	w.updatePursuit(c, at)
	if c.life.Pursuit.EscapeAt != at.Add(escapeHold).UnixMilli() {
		t.Fatal("valid separation did not start the search countdown")
	}
	w.updatePursuit(c, at.Add(2*time.Second))
	if !c.life.Wanted || c.life.Pursuit.EscapeAt != 0 {
		t.Fatal("stale samples allowed search to continue")
	}
	// Fresh samples sustain the countdown and settle the chase without a fine.
	at = at.Add(3 * time.Second)
	for i := 0; i <= int(escapeHold/(250*time.Millisecond)); i++ {
		next := at.Add(time.Duration(i) * 250 * time.Millisecond)
		sample(next, "lead", 95)
		sample(next, "backup", 100)
		w.updatePursuit(c, next)
	}
	if c.life.Wanted || c.life.Pursuit != nil || c.life.Balance != lifeStartingBalance || c.enforcementAllowed(at.Add(escapeHold)) {
		t.Fatal("evading did not clear the pursuit with a cooldown and no fine")
	}
}

func TestTrafficGoalContinuesBeyondTheVisibleMeet(t *testing.T) {
	w, now := makeWorld(), time.Now()
	owner := add(w, now)
	owner.trafficEnabled, owner.ready, owner.moved = true, true, now
	goal := [2]float64{800, 0}
	id := owner.ID + "-00000001"
	car := &trafficCar{trafficPose: trafficPose{ID: id, Kind: "bus", X: 600, Road: 7, Dir: 1, Goal: &goal}, Owner: owner.ID, updated: now.Add(-250 * time.Millisecond)}
	w.fleet = map[string]*trafficCar{id: car}
	p := car.trafficPose
	p.X = 615
	w.acceptTraffic(owner, message{Seq: 1, Traffic: []trafficPose{p}}, now)
	if car.X != 615 {
		t.Fatal("valid goal trip stopped at the old display boundary")
	}
	w.shareTraffic(now, map[[2]int][]*client{{0, 0}: {owner}})
	var packet struct{ Cars []trafficCar }
	if err := json.Unmarshal(<-owner.out, &packet); err != nil || len(packet.Cars) != 1 || packet.Cars[0].Goal == nil {
		t.Fatalf("trip goal missing from the owner's fleet update: %v", err)
	}
}
