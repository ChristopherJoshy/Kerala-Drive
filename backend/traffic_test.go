package main

import (
	"encoding/json"
	"testing"
	"time"
)

func TestTrafficContactHistory(t *testing.T) {
	w := makeWorld()
	now := time.Now()
	owner, driver := add(w, now), add(w, now)
	for _, c := range []*client{owner, driver} {
		c.trafficEnabled, c.ready, c.moved = true, true, now
		c.Model = "gt"
	}
	car := trafficPose{ID: owner.ID + "-00000001", Kind: "taxi", Dir: 1, X: 10}
	publish := func(seq uint32) {
		w.acceptTraffic(owner, message{Seq: seq, Traffic: []trafficPose{car}}, now)
		now = now.Add(100 * time.Millisecond)
	}
	publish(1)
	car.X = 18
	publish(2)
	hit := message{Type: "impact", Ride: car.ID, X: 4}
	driver.Y = 8
	w.trafficAction(driver, hit, now)
	driver.Y = 0
	w.trafficAction(driver, message{Type: "impact", Ride: car.ID, X: 100}, now)
	if len(owner.out) != 0 {
		t.Fatal("accepted impact across bridge decks or excessive impulse")
	}
	w.trafficAction(driver, hit, now)
	if len(owner.out) != 1 {
		t.Fatal("recent contact was lost to latency")
	}
	<-owner.out
	w.trafficAction(driver, hit, now.Add(300*time.Millisecond))
	if len(owner.out) != 0 {
		t.Fatal("accepted stale contact")
	}
	car.X = 250
	publish(3)
	if w.fleet[car.ID].X != 18 {
		t.Fatal("accepted impossible jump")
	}
	owner.X = 110
	retire := message{Seq: 4, Retired: []string{car.ID}}
	w.acceptTraffic(driver, retire, now)
	if len(w.fleet) != 1 {
		t.Fatal("non-owner retired a car")
	}
	w.acceptTraffic(owner, retire, now)
	if len(w.fleet) != 0 {
		t.Fatal("owner could not retire a distant car")
	}
}

func TestTrafficDriverMemory(t *testing.T) {
	w := makeWorld()
	now := time.Now()
	a, b := add(w, now), add(w, now)
	for _, c := range []*client{a, b} {
		c.trafficEnabled, c.ready, c.moved, c.Model, c.Speed = true, true, now, "gt", 6
	}
	p := trafficPose{ID: a.ID + "-00000002", Kind: "sedan", X: 5, Dir: 1}
	w.acceptTraffic(a, message{Seq: 1, Traffic: []trafficPose{p}}, now)
	car := w.fleet[p.ID]
	hit := message{Type: "impact", Ride: p.ID, State: State{Speed: 3}}
	w.trafficAction(a, hit, now)
	if car.Pursuing != "" || len(a.out) != 0 {
		t.Fatal("single scrape was escalated or applied twice")
	}
	w.trafficAction(a, hit, now.Add(300*time.Millisecond))
	if car.Pursuing != "" {
		t.Fatal("persistent contact counted as a new incident")
	}
	now = now.Add(1200 * time.Millisecond)
	a.moved, b.moved = now, now
	w.trafficAction(b, hit, now)
	if car.Pursuing != "" {
		t.Fatal("the wrong driver inherited the warning")
	}
	now = now.Add(1200 * time.Millisecond)
	a.moved, b.moved = now, now
	w.trafficAction(b, hit, now)
	w.frame(now)
	if car.Owner != b.ID || car.Pursuing != b.ID || car.Until <= now.UnixMilli() {
		t.Fatalf("missing driver chase %+v", car)
	}
	b.Model = "walk"
	if !car.react(now, b, false) || car.Reaction != "fight" {
		t.Fatal("driver did not leave stopped vehicle")
	}
	p.Driver = &[6]float64{5.5, 0, 1, 0, 0, .6}
	w.acceptTraffic(b, message{Seq: 1, Traffic: []trafficPose{p}}, now.Add(100*time.Millisecond))
	if car.Driver == nil {
		t.Fatal("nearby driver missing from traffic snapshot")
	}
	p.Driver = &[6]float64{57, 0, 1, 0, 0, .6}
	w.acceptTraffic(b, message{Seq: 2, Traffic: []trafficPose{p}}, now.Add(200*time.Millisecond))
	if car.Driver != nil {
		t.Fatal("accepted impossible pedestrian position")
	}
	b.X = 200
	w.frame(now.Add(300 * time.Millisecond))
	if car.Pursuing != "" || car.Driver != nil || car.Reaction != "cooldown" {
		t.Fatal("driver kept pursuing after escape")
	}
	car.remember(a, 8, now.Add(time.Second))
	if car.Pursuing != "" {
		t.Fatal("cooldown was bypassed")
	}
	now = now.Add(time.Minute)
	car.react(now, nil, false)
	if car.Reaction != "" {
		t.Fatal("driver did not return to normal")
	}
	b.Model = "gt"
	car.remember(b, 3, now)
	if car.Pursuing != "" {
		t.Fatal("expired scrape remained in memory")
	}
	car.remember(a, 7, now.Add(2*time.Second))
	if car.Pursuing != a.ID {
		t.Fatal("hard collision did not provoke a driver")
	}
}

func TestOffendingNPCMayFlee(t *testing.T) {
	now := time.Now()
	driver := &client{}
	driver.ID, driver.Z = "local", -5
	fled := 0
	for road := 0; road < 8; road++ {
		car := trafficCar{trafficPose: trafficPose{ID: "aabbccdd-00000000", Kind: "taxi", Speed: 9, Road: int64(road)}}
		car.remember(driver, 8, now)
		if car.Pursuing != "" {
			t.Fatal("NPC blamed a stationary player")
		}
		if car.Reaction == "flee" {
			fled++
		}
		car.react(now.Add(10*time.Second), driver, false)
		if car.Reaction != "" {
			t.Fatal("driver never returned to normal")
		}
		car.Kind = "ksrtc"
		car.remember(driver, 8, now)
		if car.Reaction == "flee" {
			t.Fatal("bus abandoned its route")
		}
	}
	if fled != 2 {
		t.Fatal("expected different driver responses", fled)
	}
}

func TestEncounterBoundAndHandover(t *testing.T) {
	now := time.Now()
	car := trafficCar{trafficPose: trafficPose{ID: "aabbccdd-00000000", Kind: "sedan"}}
	d := &client{}
	d.Speed = 6
	for i, id := range []string{"old", "a", "b", "c", "d"} {
		d.ID = id
		car.remember(d, 3, now.Add(time.Duration(i)*time.Second))
	}
	for _, e := range car.encounters {
		if e.player == "old" {
			t.Fatal("oldest interaction remained")
		}
	}
	car.Owner = "new-owner"
	d.ID = "b"
	car.remember(d, 3, now.Add(6*time.Second))
	if car.Pursuing != "b" {
		t.Fatal("handover forgot a recent interaction")
	}
	car.react(now.Add(25*time.Second), d, false)
	if car.Reaction != "cooldown" {
		t.Fatal("pursuit did not expire")
	}
}

func TestSharedKSRTC(t *testing.T) {
	w := makeWorld()
	now := time.Now()
	a, b, far := add(w, now), add(w, now), add(w, now)
	for _, c := range []*client{a, b, far} {
		c.trafficEnabled = true
		c.ready = true
		c.moved = now
	}
	a.X, b.X, far.X = 499, 501, 1500
	bus := trafficPose{ID: a.ID + "-00000001", Kind: "ksrtc", X: 510, Y: 12, Z: 32, Speed: 8, Dir: 1, Road: 12345, Sign: "പാലാ"}
	sendCar := func(c *client, p trafficPose, seq uint32) {
		w.acceptTraffic(c, message{Seq: seq, Traffic: []trafficPose{p}}, now)
	}
	sendCar(a, bus, 1)
	other := bus
	other.ID = b.ID + "-00000001"
	sendCar(b, other, 1)
	if len(w.fleet) != 1 {
		t.Fatal("duplicate bus")
	}
	check := func(c *client, owner string) {
		t.Helper()
		var packet struct {
			Type string
			Cars []trafficCar
		}
		if len(c.out) == 0 || json.Unmarshal(<-c.out, &packet) != nil || packet.Type != "traffic" {
			t.Fatal("missing snapshot")
		}
		if owner == "" {
			if len(packet.Cars) != 0 {
				t.Fatal("traffic leaked to another district")
			}
		} else if len(packet.Cars) != 1 || packet.Cars[0].trafficPose != bus || packet.Cars[0].Owner != owner {
			t.Fatalf("wrong shared vehicle %+v", packet.Cars)
		}
		<-c.out
	}
	w.frame(now)
	check(a, a.ID)
	check(b, a.ID)
	check(far, "")
	now = now.Add(100 * time.Millisecond)
	other = bus
	other.X++
	sendCar(b, other, 2)
	if w.fleet[bus.ID].X != bus.X {
		t.Fatal("follower moved the bus")
	}
	w.leave(a, now, true)
	w.frame(now)
	check(b, b.ID)
	now = now.Add(100 * time.Millisecond)
	bus.X++
	sendCar(b, bus, 3)
	w.frame(now)
	check(b, b.ID)
	w.leave(b, now, true)
	w.frame(now.Add(2 * time.Second))
	if len(w.fleet) != 0 {
		t.Fatal("abandoned traffic persisted")
	}
}
