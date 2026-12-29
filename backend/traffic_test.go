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
