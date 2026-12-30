package main

import (
	"encoding/hex"
	"math"
	"sort"
	"strings"
	"time"
)

// One browser runs the mapped lane and junction simulation for each NPC.
// The world decides which vehicles exist and who may advance each one.
type trafficPose struct {
	ID    string      `json:"id"`
	Kind  string      `json:"kind"`
	X     float64     `json:"x"`
	Y     float64     `json:"y"`
	Z     float64     `json:"z"`
	A     float64     `json:"a"`
	Speed float64     `json:"v"`
	Road  int64       `json:"road"`
	Dir   int         `json:"dir"`
	Wait  float64     `json:"wait,omitempty"`
	Sign  string      `json:"sign,omitempty"`
	Horn  uint32      `json:"horn,omitempty"`
	Goal  *[2]float64 `json:"goal,omitempty"`
}
type trafficCar struct {
	trafficPose
	Owner   string `json:"owner"`
	Stamp   int64  `json:"stamp"`
	updated time.Time
	history [4]contactSample
	cursor  int
}
type contactSample struct {
	x, y, z float64
	stamp   int64
}
type trafficClient struct {
	trafficEnabled                    bool
	moved, lastTraffic                time.Time
	ack                               uint32
	riding                            string
	lastClock, lastAction, lastImpact time.Time
	lastListeners                     time.Time
}
type trafficWorld struct {
	fleet     map[string]*trafficCar
	lastShare time.Time
}

// Only send a complete roster when the player opens the mute controls.
func (w *world) listeners(c *client, now time.Time) {
	if !c.ready || now.Sub(c.lastListeners) < 500*time.Millisecond {
		return
	}
	c.lastListeners = now
	names := map[string]string{}
	for e := range w.conversationNeighbors(c) {
		if voiceDistanceSq(e, c) < voiceRange*voiceRange {
			names[e.ID] = e.Name
		}
	}
	send(c, map[string]any{"type": "listeners", "names": names})
}

func (w *world) inEarshot(c *client) bool {
	for e := range w.conversationNeighbors(c) {
		if !e.muted[c.ID] && voiceDistanceSq(c, e) < voiceRange*voiceRange {
			return true
		}
	}
	return false
}

func (p trafficPose) rangeSq(c *client) float64 {
	x, z := p.X-c.X, p.Z-c.Z
	return x*x + z*z
}
func (p trafficPose) valid() bool {
	if p.Goal != nil && math.Hypot(p.X-p.Goal[0], p.Z-p.Goal[1]) > 1300 {
		return false
	}
	switch p.Kind {
	case "ksrtc", "bus", "auto", "taxi", "sedan", "suv", "truck", "van":
	default:
		return false
	}
	if len(p.ID) != 17 || p.ID[8] != '-' || len(p.Sign) > 120 || strings.ContainsAny(p.Sign, "<>\r\n") {
		return false
	}
	_, err := hex.DecodeString(p.ID[9:])
	return err == nil && math.Abs(p.A) <= 10000 && p.Y >= -100 && p.Y <= 4000 && p.Speed >= 0 && p.Speed <= 100 && p.Wait >= 0 && p.Wait <= 25 && (p.Dir == 1 || p.Dir == -1)
}

func sampleTime(now time.Time, stamp int64) int64 {
	ms := now.UnixMilli()
	if stamp < ms-200 || stamp > ms {
		return ms
	}
	return stamp
}

// Only the current simulator applies a shared stop or impulse. Check a
// contact against the short history the other driver could have seen.
func nearTrafficContact(c *client, car *trafficCar, now time.Time) bool {
	near := func(x, y, z float64) bool { return math.Abs(c.Y-y) < 3 && math.Hypot(c.X-x, c.Z-z) < 15 }
	if near(car.X, car.Y, car.Z) {
		return true
	}
	for _, p := range car.history {
		if p.stamp > 0 && now.UnixMilli()-p.stamp <= 400 && near(p.x, p.y, p.z) {
			return true
		}
	}
	return false
}

func (w *world) trafficAction(c *client, m message, now time.Time) {
	car := w.fleet[m.Ride]
	if car == nil || !c.trafficEnabled || !c.ready || now.Sub(c.moved) > time.Second {
		return
	}
	if m.Type == "impact" {
		_, purchasedModel := lifeCars[c.Model]
		if c.ID == car.Owner || now.Sub(c.lastImpact) < 200*time.Millisecond || math.Hypot(m.X, m.Z) > 90 || (c.Model != "gt" && c.Model != "time" && c.Model != "coast" && !purchasedModel) {
			return
		}
		if !nearTrafficContact(c, car, now) {
			return
		}
		c.lastImpact = now
		w.notePursuitContact(c, car.ID, now)
	} else {
		if c.Model != "walk" || car.rangeSq(c) > 32*32 || math.Abs(c.Y-car.Y) > 3 || m.Type == "hail" && now.Sub(c.lastAction) < 100*time.Millisecond {
			return
		}
		c.lastAction = now
	}
	for _, owner := range w.members {
		if owner.ID == car.Owner && owner.conn != nil && owner.active {
			send(owner, map[string]any{"type": m.Type, "ride": car.ID, "x": m.X, "z": m.Z})
			return
		}
	}
}

func (w *world) acceptTraffic(c *client, m message, now time.Time) {
	if !c.trafficEnabled || !c.ready || m.Seq <= c.ack || len(m.Traffic) > 16 || len(m.Retired) > 16 || now.Sub(c.lastTraffic) < 60*time.Millisecond {
		return
	}
	c.ack = m.Seq
	c.lastTraffic = now
	stamp := sampleTime(now, m.Stamp)
	if w.fleet == nil {
		w.fleet = make(map[string]*trafficCar)
	}
	for _, id := range m.Retired {
		if car := w.fleet[id]; car != nil && car.Owner == c.ID && car.rangeSq(c) > 70*70 {
			delete(w.fleet, id)
		}
	}
	for _, p := range m.Traffic {
		if !p.valid() || p.rangeSq(c) > 1000*1000 || p.Goal == nil && p.rangeSq(c) > 470*470 {
			continue
		}
		if car := w.fleet[p.ID]; car != nil {
			if car.Owner != c.ID || p.Kind != car.Kind || p.Sign != car.Sign || stamp <= car.Stamp {
				continue
			}
			elapsed := now.Sub(car.updated).Seconds()
			if math.Hypot(p.X-car.X, p.Z-car.Z) > 4+100*elapsed || math.Abs(p.Y-car.Y) > 4+45*elapsed {
				continue
			}
			car.history[car.cursor] = contactSample{car.X, car.Y, car.Z, car.Stamp}
			car.cursor = (car.cursor + 1) % len(car.history)
			car.trafficPose = p
			car.Stamp = stamp
			car.updated = now
			continue
		}
		if !strings.HasPrefix(p.ID, c.ID+"-") || p.rangeSq(c) > 325*325 {
			continue
		}
		count := 0
		for _, other := range w.fleet {
			if other.rangeSq(c) < 450*450 {
				count++
			}
			if math.Abs(p.Y-other.Y) < 3 && math.Hypot(p.X-other.X, p.Z-other.Z) < 16 {
				count = 12
				break
			}
		}
		if count < 12 {
			w.fleet[p.ID] = &trafficCar{trafficPose: p, Owner: c.ID, Stamp: stamp, updated: now}
		}
	}
}

func (w *world) shareTraffic(now time.Time, grid map[[2]int][]*client) {
	if now.Sub(w.lastShare) < 95*time.Millisecond {
		return
	}
	w.lastShare = now
	nearby := map[*client][]*trafficCar{}
	riders := map[string][]string{}
	owners := map[string]*client{}
	for _, list := range grid {
		for _, c := range list {
			if c.trafficEnabled {
				owners[c.ID] = c
			}
			if c.riding != "" {
				riders[c.riding] = append(riders[c.riding], c.ID)
			}
		}
	}
	for id, car := range w.fleet {
		if now.Sub(car.updated) > 3*time.Second {
			delete(w.fleet, id)
			continue
		}
		x, z := int(math.Floor(car.X/500)), int(math.Floor(car.Z/500))
		var next *client
		best := math.Inf(1)
		for i := x - 1; i <= x+1; i++ {
			for j := z - 1; j <= z+1; j++ {
				for _, c := range grid[[2]int{i, j}] {
					d := car.rangeSq(c)
					if !c.trafficEnabled || d > 450*450 {
						continue
					}
					nearby[c] = append(nearby[c], car)
					if now.Sub(c.moved) > time.Second {
						continue
					}
					if c.ID == car.Owner {
						if now.Sub(car.updated) > 1500*time.Millisecond {
							continue
						}
						d -= 150 * 150
					}
					if d < best {
						best = d
						next = c
					}
				}
			}
		}
		if next == nil {
			owner := owners[car.Owner]
			if car.Goal != nil && owner != nil && car.rangeSq(owner) <= 1000*1000 && now.Sub(owner.moved) <= time.Second {
				if car.rangeSq(owner) > 450*450 {
					nearby[owner] = append(nearby[owner], car)
				}
			} else if now.Sub(car.updated) > 1500*time.Millisecond {
				delete(w.fleet, id)
			}
		} else if car.Owner != next.ID {
			car.Owner = next.ID
			car.updated = now
		}
	}
	for _, list := range grid {
		for _, c := range list {
			if !c.trafficEnabled {
				continue
			}
			cars := nearby[c]
			if len(cars) > 16 {
				sort.Slice(cars, func(i, j int) bool { return cars[i].rangeSq(c) < cars[j].rangeSq(c) })
				cars = cars[:16]
			}
			var passengers map[string]string
			for _, car := range cars {
				for _, id := range riders[car.ID] {
					if passengers == nil {
						passengers = make(map[string]string)
					}
					passengers[id] = car.ID
				}
			}
			send(c, map[string]any{"type": "traffic", "ack": c.ack, "cars": cars, "riders": passengers, "x": c.X, "z": c.Z, "listeners": w.inEarshot(c)})
		}
	}
}
