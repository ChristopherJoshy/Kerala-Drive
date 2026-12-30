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
			if !p.duels || !p.canFight(now) || now.Before(p.protectedUntil) || p.muted[c.ID] || c.muted[p.ID] {
				continue
			}
			u, v := p.X-x, p.Z-z
			t := (u*dx + v*dz) / (flat * flat)
			if t <= 0 || t > best || math.Hypot(u-dx*t, v-dz*t) > .42 {
				continue
			}
			h := y + t*dy - p.Y
			if h < 0 || h > 2.02 {
				continue
			}
			target, best = p, t
		}
	}
	event := map[string]any{"type": "combat", "action": "fire", "id": c.ID, "start": [3]float64{x, y, z}, "end": [3]float64{x + dx*best, y + dy*best, z + dz*best}}
	if target != nil {
		event["target"] = target.ID
		event["health"] = target.hurt(25, now)
	}
	send(c, event)
	for p := range w.conversationNeighbors(c) {
		if !p.muted[c.ID] && voiceDistanceSq(c, p) < 80*80 && (p == target || len(p.out) < cap(p.out)/2) {
			send(p, event)
		}
	}
}
