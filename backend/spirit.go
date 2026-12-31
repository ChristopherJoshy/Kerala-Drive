package main

import (
	"math"
	"strconv"
	"strings"
	"time"
)

// One encounter per world. Only the server chooses victims, advances the
// spirit and applies hits. No new per-player loop when the world is quiet.
type haunting struct {
	Type                                string  `json:"type"`
	Action                              string  `json:"action"`
	Name                                string  `json:"name"`
	Caster                              string  `json:"caster"`
	Target                              string  `json:"target"`
	Seed                                uint64  `json:"seed"`
	Start                               int64   `json:"start"`
	HP                                  int     `json:"hp"`
	X                                   float64 `json:"x"`
	Y                                   float64 `json:"y"`
	Z                                   float64 `json:"z"`
	Strike                              int64   `json:"strike"`
	last, nextSend, nextStrike, expires time.Time
	fallen                              map[string]bool
}

func (w *world) spiritEvent(action string) {
	s := w.spirit
	s.Action = action
	for _, p := range w.members {
		if !p.active || p.conn == nil {
			continue
		}
		if action == "move" && (math.Hypot(p.X-s.X, p.Z-s.Z) > 160 || len(p.out) > cap(p.out)/2) {
			continue
		}
		send(p, s)
	}
}

func (w *world) summon(c *client, now time.Time) string {
	l := c.carry
	if l == nil || l.carrier != c || !l.tied || l.target != nil || c.Model != "walk" || !c.lifePoseFresh(now) || c.health(now) == 0 || l.expired(now) {
		return "Tie a pedestrian first."
	}
	seed, err := strconv.ParseUint(strings.TrimPrefix(l.npc, "npc:"), 10, 32)
	if err != nil || seed%14 == 1 || seed%14 == 10 {
		return "Only a human NPC can open the seal."
	}
	if a := l.anchor; a != nil {
		if math.Hypot(a.X-c.X, a.Z-c.Z) > 4 {
			return "Stand closer to the rope."
		}
	} else if !c.activeCarNearby() {
		return "Stand beside your car."
	}
	if w.spirit != nil {
		return "A spirit is already loose."
	}
	if now.Before(w.nextRitual) {
		return "The seal is cooling down."
	}
	w.endCarry(c, "ritual", now)
	w.spirit = &haunting{Type: "spirit", Name: c.Name, Caster: c.ID, Seed: seed, HP: 100, Start: now.UnixMilli(),
		last: now.Add(4 * time.Second), expires: now.Add(3 * time.Minute), fallen: make(map[string]bool)}
	w.spirit.warp(c, now.Add(4*time.Second))
	w.spiritEvent("ritual")
	return ""
}

func (s *haunting) warp(c *client, now time.Time) {
	s.Target = c.ID
	s.X = c.X + math.Sin(c.A)*11
	s.Z = c.Z - math.Cos(c.A)*11
	s.Y = c.Y
	s.Strike = 0
	s.nextStrike = now.Add(1500 * time.Millisecond)
}

func (w *world) endSpirit(now time.Time, action string) {
	w.spiritEvent(action)
	w.spirit = nil
	w.nextRitual = now.Add(time.Minute)
}

func (w *world) stepSpirit(now time.Time) {
	s := w.spirit
	if s == nil || !now.After(s.last) {
		return
	}
	if !now.Before(s.expires) {
		w.endSpirit(now, "fade")
		return
	}
	dt := min(.15, now.Sub(s.last).Seconds())
	s.last = now
	var target, next *client
	for _, p := range w.members {
		if s.fallen[p.ID] || !p.lifePoseFresh(now) || p.carry != nil || p.riding != "" {
			continue
		}
		if p.health(now) == 0 {
			s.fallen[p.ID] = true
			continue
		}
		if p.ID == s.Target {
			target = p
			break
		}
		if next == nil || p.ID < next.ID {
			next = p
		}
	}
	if target == nil {
		if next == nil {
			w.endSpirit(now, "fade")
			return
		}
		s.warp(next, now)
		w.spiritEvent("warp")
		return
	}
	dx, dz := target.X-s.X, target.Z-s.Z
	r := math.Hypot(dx, dz)
	if r > 85 || math.Abs(target.Y-s.Y) > 18 {
		s.warp(target, now)
		w.spiritEvent("warp")
		return
	}
	if r > 1.55 {
		k := min(r-1.55, 4.2*dt) / r
		s.X += dx * k
		s.Z += dz * k
	}
	s.Y += math.Max(-6*dt, math.Min(6*dt, target.Y-s.Y))
	// A telegraphed strike can be dodged. Damage is checked at impact.
	if s.Strike > 0 && now.UnixMilli() >= s.Strike {
		if r < 2.9 && math.Abs(target.Y-s.Y) < 2.6 && !now.Before(target.protectedUntil) {
			hp := target.hurt(25, now)
			send(target, map[string]any{"type": "combat", "action": "hurt", "target": target.ID, "health": hp})
			if hp == 0 {
				s.fallen[target.ID] = true
			}
		}
		s.Strike = 0
	} else if s.Strike == 0 && r < 2.65 && !now.Before(s.nextStrike) {
		s.Strike = now.Add(600 * time.Millisecond).UnixMilli()
		s.nextStrike = now.Add(2 * time.Second)
	}
	if !now.Before(s.nextSend) {
		s.nextSend = now.Add(100 * time.Millisecond)
		w.spiritEvent("move")
	}
}

// Return the fraction along the already range-checked, cover-limited
// shot. An intervening player takes priority over a more distant spirit.
func (w *world) spiritHit(c *client, dx, dy, dz, best float64, now time.Time) float64 {
	s := w.spirit
	flat := dx*dx + dz*dz
	if s == nil || now.UnixMilli() < s.Start+4000 || flat < .0025 {
		return 0
	}
	x, z := s.X-c.X, s.Z-c.Z
	t := (x*dx + z*dz) / flat
	h := c.Y + 1.55 + t*dy - s.Y
	if t <= 0 || t > best || math.Hypot(x-t*dx, z-t*dz) > .88 || h < 0 || h > 3.6 {
		return 0
	}
	s.HP = max(0, s.HP-10)
	if s.HP > 0 {
		w.spiritEvent("hit")
	}
	return t
}
