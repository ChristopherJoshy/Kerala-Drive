package main

import "time"

var emoteActions = map[string]struct{}{
	"wave": {}, "row": {}, "whistle": {}, "drum": {}, "point": {},
	"pour": {}, "shade": {}, "serve": {}, "clap": {}, "catch": {},
	"kick": {}, "taste": {}, "salute": {}, "stretch": {}, "jump": {},
	"cheer": {}, "dance": {}, "bow": {}, "heart": {}, "victory": {},
}

// Cosmetic gestures only. Pick positions and recipients on the server.
// Pranks are opt-in for both players and cannot change a wallet or a pose.
func (w *world) gesture(c *client, m message, now time.Time) {
	if !c.lifePoseFresh(now) || c.Model != "walk" || c.carry != nil || now.Sub(c.lastGesture) < 1200*time.Millisecond {
		return
	}
	_, emote := emoteActions[m.Action]
	if !emote && m.Action != "pop" && m.Action != "take" {
		return
	}
	c.lastGesture = now
	event := map[string]any{"type": "gesture", "action": m.Action, "id": c.ID}
	if m.Action == "pop" {
		if !c.chaos || len(m.Target) != 8 || m.Target == c.ID {
			return
		}
		for _, p := range w.members {
			if p.ID != m.Target {
				continue
			}
			if !p.chaos || !p.lifePoseFresh(now) || p.Model != "walk" || p.carry != nil || p.muted[c.ID] || c.muted[p.ID] || voiceDistanceSq(c, p) > 36 || now.Sub(p.lastPrank) < 4*time.Second {
				return
			}
			p.lastPrank = now
			event["target"] = p.ID
			break
		}
		if event["target"] == nil {
			return
		}
	}
	for _, p := range w.members {
		if p != c && p.lifePoseFresh(now) && !p.muted[c.ID] && voiceDistanceSq(c, p) < 35*35 {
			if target, ok := event["target"].(string); ok && p.muted[target] {
				continue
			}
			send(p, event)
		}
	}
}
