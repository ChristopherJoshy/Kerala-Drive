package main

import (
	"math"
	"time"
)

type combatant struct {
	duels                                       bool
	wounds, used                                int
	nextShot, reloadAt, lastHit, protectedUntil time.Time
}

func (c *client) health(now time.Time) int {
	if c.wounds >= 100 && now.Sub(c.lastHit) >= 1500*time.Millisecond {
		c.wounds = 0
	}
	return 100 - c.wounds
}

func (c *client) hurt(amount int, now time.Time) int {
	c.wounds = min(100, c.wounds+amount)
	c.lastHit = now
	if c.wounds == 100 {
		c.protectedUntil = now.Add(6 * time.Second)
	}
	return 100 - c.wounds
}

// Occupants can be hit through the glass even though only a player on foot
// can shoot. Keep carry restraints and spawn protection independent of duels.
func (c *client) shotVolume(now time.Time) (x, y, z, height, radius float64, ok bool) {
	if !c.lifePoseFresh(now) || c.health(now) <= 0 || now.Before(c.protectedUntil) {
		return
	}
	x, y, z, height, radius, ok = c.X, c.Y, c.Z, 2.06, .46, true
	if c.carry != nil && c.carry.target == c && !c.carry.seat {
		y += 1.02
		height = .94
		radius = .81
	} else if c.Model != "walk" || c.riding != "" || c.carry != nil && c.carry.seat {
		if c.Model != "walk" {
			x += math.Cos(c.A) * .42
			z += math.Sin(c.A) * .42
		}
		y += .49
		height = 1.32
		radius = .52
		if c.Model == "bus" || c.riding != "" {
			height = 2.8
			radius = .8
		}
	}
	return
}

func (c *client) canFight(now time.Time) bool {
	return c.Model == "walk" && c.lifePoseFresh(now) && c.carry == nil && c.riding == "" && c.health(now) > 0
}

// The client supplies the first scenery contact along its sight line. It
// never chooses another player's ID, hit points, damage or shot origin.
func (w *world) combat(c *client, m message, now time.Time) {
	if m.Action == "duels" {
		c.duels = m.Data == "on"
		return
	}
	if !c.canFight(now) {
		return
	}
	if m.Action == "punch" {
		if now.Before(c.nextShot) {
			return
		}
		c.nextShot = now.Add(490 * time.Millisecond)
		reach := min(2.15, m.Speed)
		var victim *client
		for p := range w.conversationNeighbors(c) {
			if !c.duels || !p.duels || !p.canFight(now) || p.muted[c.ID] || c.muted[p.ID] || now.Before(p.protectedUntil) || math.Abs(p.Y-c.Y) > 1.18 {
				continue
			}
			x, z := p.X-c.X, p.Z-c.Z
			r := math.Hypot(x, z)
			if r > reach || x*math.Sin(c.A)-z*math.Cos(c.A) < .6*r {
				continue
			}
			victim = p
			reach = r
		}
		event := map[string]any{"type": "combat", "action": "punch", "id": c.ID}
		if victim != nil {
			event["target"] = victim.ID
			event["health"] = victim.hurt(18, now)
		}
		send(c, event)
		for p := range w.conversationNeighbors(c) {
			if !p.muted[c.ID] && voiceDistanceSq(c, p) < 35*35 {
				send(p, event)
			}
		}
		return
	}
	if m.Action == "fall" {
		send(c, map[string]any{"type": "combat", "action": "hurt", "target": c.ID, "health": c.hurt(100, now)})
		return
	}
	if m.Action == "hurt" {
		if now.Before(c.protectedUntil) || now.Sub(c.lastHit) < 480*time.Millisecond {
			return
		}
		send(c, map[string]any{"type": "combat", "action": "hurt", "target": c.ID, "health": c.hurt(15, now)})
		return
	}
	if !c.reloadAt.IsZero() {
		if now.Before(c.reloadAt) {
			return
		}
		c.used = 0
		c.reloadAt = time.Time{}
	}
	if m.Action == "reload" && c.used > 0 {
		c.reloadAt = now.Add(1200 * time.Millisecond)
		return
	}
	if m.Action != "fire" || now.Before(c.nextShot) {
		return
	}
	x, y, z := c.X, c.Y+1.55, c.Z
	dx, dy, dz := m.X-x, m.Y-y, m.Z-z
	flat := math.Hypot(dx, dz)
	length := math.Hypot(flat, dy)
	if !(length > .05 && length <= 52) || flat > 1 && dx*math.Sin(c.A)-dz*math.Cos(c.A) < flat*.72 {
		return
	}
	c.nextShot = now.Add(180 * time.Millisecond)
	c.used++
	if c.used >= 8 {
		c.reloadAt = now.Add(1200 * time.Millisecond)
	}
	var target *client
	best := 1.0
	if c.duels && flat > .05 {
		for p := range w.conversationNeighbors(c) {
			if !p.duels || p.muted[c.ID] || c.muted[p.ID] {
				continue
			}
			px, py, pz, height, radius, ok := p.shotVolume(now)
			if !ok {
				continue
			}
			u, v := px-x, pz-z
			t := (u*dx + v*dz) / (flat * flat)
			if t <= 0 || t > best || math.Hypot(u-dx*t, v-dz*t) > radius {
				continue
			}
			h := y + t*dy - py
			if h < 0 || h > height {
				continue
			}
			target, best = p, t
		}
	}
	boss := w.spiritHit(c, dx, dy, dz, best, now)
	if boss > 0 {
		best = boss
		target = nil
	}
	event := map[string]any{"type": "combat", "action": "fire", "id": c.ID, "start": [3]float64{x, y, z}, "end": [3]float64{x + dx*best, y + dy*best, z + dz*best}}
	if boss > 0 {
		event["target"] = "spirit"
		event["health"] = w.spirit.HP
		if w.spirit.HP == 0 {
			w.endSpirit(now, "banish")
		}
	}
	if target != nil {
		event["target"] = target.ID
		hp := target.hurt(25, now)
		event["health"] = hp
		if hp == 0 {
			w.endCarry(target, "release", now)
			w.emptySeats(target, now)
		}
	}
	send(c, event)
	for p := range w.conversationNeighbors(c) {
		if !p.muted[c.ID] && voiceDistanceSq(c, p) < 80*80 && (p == target || len(p.out) < cap(p.out)/2) {
			send(p, event)
		}
	}
}
