package main

import (
	"fmt"
	"math"
	"time"
)

type pursuitContact struct {
	at   time.Time
	x, z float64
}

type policeSample struct {
	at, stoppedNear time.Time
	x, y, z         float64
}

const escapeHold = 12 * time.Second

type pursuitBrief struct {
	Tier     int   `json:"tier"`
	Since    int64 `json:"since"`
	Ends     int64 `json:"ends"`
	EscapeAt int64 `json:"escapeAt,omitempty"`
}

func (s *lifeState) startPursuit(now time.Time, duration time.Duration, enforcement bool) {
	s.Wanted, s.enforcementWanted = true, enforcement
	s.wantedUntil = now.Add(duration)
	s.escapeSince, s.dispatchWindow = time.Time{}, now
	s.policeCar, s.backup = policeSample{}, [2]policeSample{}
	s.Pursuit = &pursuitBrief{Tier: 1, Since: now.UnixMilli(), Ends: s.wantedUntil.UnixMilli()}
}

func (s *lifeState) finishPursuit(now time.Time, cooldown time.Duration) {
	s.Wanted, s.enforcementWanted = false, false
	s.Pursuit = nil
	s.escapeSince = time.Time{}
	s.policeCar, s.backup = policeSample{}, [2]policeSample{}
	s.wantedAfter = now.Add(cooldown)
}

func (s *lifeState) pursuitBrief(tier int, escapeAt time.Time) {
	info := *s.Pursuit
	info.Tier, info.EscapeAt = tier, 0
	if !escapeAt.IsZero() {
		info.EscapeAt = escapeAt.UnixMilli()
	}
	s.Pursuit = &info
}

func (s *lifeState) pursuitUnits() [3]*policeSample {
	return [3]*policeSample{&s.policeCar, &s.backup[0], &s.backup[1]}
}

func policeRange(c *client, x, y, z float64) float64 {
	return math.Hypot(math.Hypot(c.X-x, c.Z-z), c.Y-y)
}

func (c *client) enforcementAllowed(now time.Time) bool {
	s := c.life
	return s != nil && s.Pursuits && !s.Police && !s.Wanted && s.Mission == nil && s.Ticket == nil && s.Tea == nil &&
		c.Model != "walk" && c.riding == "" && !now.Before(s.wantedAfter)
}

func (c *client) togglePursuits() string {
	s := c.life
	s.Pursuits = !s.Pursuits
	s.incident = pursuitContact{}
	s.speedingSince = time.Time{}
	if s.Pursuits {
		return "Traffic enforcement enabled. Police can respond to speeding and hit-and-run incidents."
	}
	if s.enforcementWanted {
		s.finishPursuit(time.Time{}, 0)
	}
	return "Traffic enforcement disabled."
}

func (w *world) notePursuitContact(c *client, id string, now time.Time) {
	if !c.enforcementAllowed(now) || !c.life.incident.at.IsZero() {
		return
	}
	if id != "" {
		car := w.fleet[id]
		if car == nil || now.Sub(car.updated) > time.Second || !nearTrafficContact(c, car, now) {
			return
		}
	} else if now.Sub(c.life.lastDriving) > 900*time.Millisecond {
		return
	}
	c.life.incident = pursuitContact{now, c.X, c.Z}
}

func (c *client) drivePursuit(now, previous time.Time) {
	s := c.life
	if s == nil {
		return
	}
	if c.Model != "walk" && math.Abs(c.Speed) >= 3 {
		s.lastDriving = now
	}
	for _, car := range s.pursuitUnits() {
		if !car.stoppedNear.IsZero() && (math.Abs(c.Speed) > 2 || math.Abs(c.Y-car.y) > 2.9 ||
			policeRange(c, car.x, car.y, car.z) > arrestRange) {
			car.stoppedNear = time.Time{}
		}
	}
	if !c.enforcementAllowed(now) {
		s.speedingSince = time.Time{}
		s.incident = pursuitContact{}
		return
	}
	if math.Abs(c.Speed) >= 35 && !now.Before(s.poseUnstable) {
		if s.speedingSince.IsZero() || now.Sub(previous) > 450*time.Millisecond {
			s.speedingSince = now
		}
		if now.Sub(s.speedingSince) >= 5*time.Second {
			c.enforcementNotice(now, "Sustained speeding")
			return
		}
	} else {
		s.speedingSince = time.Time{}
	}
	i := s.incident
	if i.at.IsZero() {
		return
	}
	age := now.Sub(i.at)
	distance := math.Hypot(c.X-i.x, c.Z-i.z)
	if age > 12*time.Second || age > time.Second && distance < 10 && math.Abs(c.Speed) < 1.5 || now.Before(s.poseUnstable) {
		s.incident = pursuitContact{}
	} else if age >= 2*time.Second && distance > 15 {
		c.enforcementNotice(now, "Leaving a collision")
	}
}

func (c *client) enforcementNotice(now time.Time, reason string) {
	s := c.life
	s.startPursuit(now, 4*time.Minute, true)
	s.incident = pursuitContact{}
	s.speedingSince = time.Time{}
	c.lifeReport(reason+" triggered a police pursuit.", nil)
}

func (w *world) samplePolice(c *client, m message, now time.Time) {
	s := c.life
	if s == nil || !s.Wanted || s.Pursuit == nil || !now.Before(s.wantedUntil) || !c.lifePoseFresh(now) {
		return
	}
	slot := 0
	switch m.Target {
	case "", "lead":
	case "backup":
		slot = 1
	case "support":
		slot = 2
	default:
		return
	}
	if slot >= s.Pursuit.Tier {
		return
	}
	rangeXZ := math.Hypot(c.X-m.X, c.Z-m.Z)
	height := math.Abs(c.Y - m.Y)
	if m.X < -160000 || m.X > 180000 || m.Z < -345000 || m.Z > 230000 || m.Y < -100 || m.Y > 4000 ||
		math.IsNaN(rangeXZ) || math.IsNaN(height) {
		return
	}
	car := s.pursuitUnits()[slot]
	elapsed := now.Sub(car.at)
	if elapsed < 80*time.Millisecond {
		return
	}
	if elapsed > time.Second {
		// A new unit starts outside the capture box. A newly reported
		// pose cannot place a unit directly beside the player.
		car.stoppedNear = time.Time{}
		if rangeXZ < 12 && (car.at.IsZero() || math.Hypot(car.x-m.X, car.z-m.Z) > 20) {
			return
		}
		if car.at.IsZero() {
			minRange, maxRange := 22.0, 81.0
			if slot != 0 {
				minRange, maxRange = 35, 125
			}
			if rangeXZ < minRange || rangeXZ > maxRange || height > 12 || !s.escapeSince.IsZero() {
				return
			}
			for _, unit := range s.pursuitUnits() {
				if !unit.at.IsZero() && now.Sub(unit.at) <= time.Second &&
					math.Abs(unit.y-m.Y) < 3 && math.Hypot(unit.x-m.X, unit.z-m.Z) < 10 {
					return
				}
			}
		}
		if !car.at.IsZero() && math.Hypot(car.x-m.X, car.z-m.Z) > 8+57*min(3, elapsed.Seconds()) {
			return
		}
	} else if math.Hypot(car.x-m.X, car.z-m.Z) > 3.8+57*elapsed.Seconds() ||
		math.Abs(car.y-m.Y) > 3+24*elapsed.Seconds() {
		car.stoppedNear = time.Time{}
		return
	}
	car.at, car.x, car.y, car.z = now, m.X, m.Y, m.Z
	if math.Hypot(rangeXZ, height) <= arrestRange && height < 2.9 && math.Abs(c.Speed) <= 2 && !now.Before(s.poseUnstable) {
		if car.stoppedNear.IsZero() {
			car.stoppedNear = now
		}
		if now.Sub(car.stoppedNear) >= 2*time.Second {
			w.arrestByPoliceNPC(c, now)
		}
	} else {
		car.stoppedNear = time.Time{}
	}
}

func (w *world) updatePursuit(c *client, now time.Time) {
	s := c.life
	if !s.Wanted || s.Pursuit == nil {
		return
	}
	if !now.Before(s.wantedUntil) {
		s.finishPursuit(now, 90*time.Second)
		c.lifeReport("Dispatch ended the pursuit. Enforcement is on cooldown.", nil)
		return
	}
	// Only recent movement packets and plausible unit samples advance escape.
	known, clear, contact := 0, true, false
	units := s.pursuitUnits()
	escapeDistance := 82.0
	if !s.escapeSince.IsZero() {
		escapeDistance = 68
	}
	for _, car := range units[:s.Pursuit.Tier] {
		if car.at.IsZero() {
			continue
		}
		known++
		range3D := policeRange(c, car.x, car.y, car.z)
		separation := math.Abs(c.Y - car.y)
		fresh := now.Sub(car.at) <= 850*time.Millisecond
		clear = clear && fresh && (range3D >= escapeDistance || separation >= 14 && range3D >= 30)
		contact = contact || fresh && range3D < 67 && separation < 10
	}
	clear = clear && c.lifePoseFresh(now) && !now.Before(s.poseUnstable) && known > 0
	if clear {
		if s.escapeSince.IsZero() {
			s.escapeSince = now
			s.pursuitBrief(s.Pursuit.Tier, now.Add(escapeHold))
			c.lifeReport("Police lost contact. Keep clear through the search.", nil)
		} else if now.Sub(s.escapeSince) >= escapeHold {
			s.finishPursuit(now, 75*time.Second)
			c.lifeReport("Pursuit evaded. Enforcement is on cooldown.", nil)
		}
		return
	}
	if !s.escapeSince.IsZero() {
		s.escapeSince = time.Time{}
		s.pursuitBrief(s.Pursuit.Tier, time.Time{})
		c.lifeReport("Search interrupted. The pursuit is active.", nil)
	}
	age, tier := now.Sub(s.dispatchWindow), s.Pursuit.Tier
	if contact && (tier == 1 && age >= 22*time.Second || tier == 2 && age >= 34*time.Second) {
		s.dispatchWindow = now
		s.pursuitBrief(tier+1, time.Time{})
		c.lifeReport("Dispatch sent another unit.", nil)
	}
}

func (w *world) arrestByPoliceNPC(c *client, now time.Time) bool {
	s := c.life
	if !s.Wanted || !now.Before(s.wantedUntil) || math.Abs(c.Speed) > 2 || now.Before(s.poseUnstable) {
		return false
	}
	var detaining *policeSample
	for _, car := range s.pursuitUnits() {
		if now.Sub(car.at) <= 600*time.Millisecond && !car.stoppedNear.IsZero() &&
			now.Sub(car.stoppedNear) >= 2*time.Second && math.Abs(c.Y-car.y) < 2.9 &&
			policeRange(c, car.x, car.y, car.z) <= arrestRange {
			detaining = car
			break
		}
	}
	if detaining == nil {
		return false
	}
	before := *s
	fine := min(s.Balance, 300)
	s.Balance -= fine
	s.finishPursuit(now, 5*time.Minute)
	if !w.saveLife(lifeChange{c, before}) {
		detaining.stoppedNear = now
		c.lifeReport("The arrest could not be saved. The pursuit remains active.", nil)
		return false
	}
	station := nearestPoliceStation(c)
	c.sendLifeTo(station)
	c.lifeReport(fmt.Sprintf("Police arrested you. You paid ₹%d and were taken to %s.", fine, station.Name), nil)
	return true
}

func nearestPoliceStation(c *client) lifeLocation {
	station, closest := lifeLocation{}, math.Inf(1)
	for _, site := range lifeMap.Locations {
		d := math.Hypot(site.X-c.X, site.Z-c.Z)
		if site.Kind == "police" && d < closest {
			station, closest = site, d
		}
	}
	return station
}
