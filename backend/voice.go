package main

import (
	"encoding/base64"
	"iter"
	"math"
	"time"
)

const voiceRange = 1500.0
const textRange = 25.0

type voicePosition struct {
	cell       [2]int
	registered bool
}

func voiceCell(x, z float64) [2]int {
	return [2]int{int(math.Floor(x / voiceRange)), int(math.Floor(z / voiceRange))}
}

func (w *world) removeVoicePosition(c *client) {
	if !c.voicePosition.registered {
		return
	}
	cell := c.voicePosition.cell
	delete(w.voiceGrid[cell], c)
	if len(w.voiceGrid[cell]) == 0 {
		delete(w.voiceGrid, cell)
	}
	c.voicePosition.registered = false
}

func (w *world) updateVoicePosition(c *client, x, z float64) {
	cell := voiceCell(x, z)
	if c.voicePosition.registered && c.voicePosition.cell == cell {
		return
	}
	w.removeVoicePosition(c)
	if w.voiceGrid == nil {
		w.voiceGrid = make(map[[2]int]map[*client]struct{})
	}
	if w.voiceGrid[cell] == nil {
		w.voiceGrid[cell] = make(map[*client]struct{})
	}
	w.voiceGrid[cell][c] = struct{}{}
	c.voicePosition = voicePosition{cell, true}
}

func (w *world) conversationNeighbors(c *client) iter.Seq[*client] {
	cell := voiceCell(c.X, c.Z)
	return func(yield func(*client) bool) {
		for x := cell[0] - 1; x <= cell[0]+1; x++ {
			for z := cell[1] - 1; z <= cell[1]+1; z++ {
				for e := range w.voiceGrid[[2]int{x, z}] {
					if e != c && e.active && e.ready && e.conn != nil && !yield(e) {
						return
					}
				}
			}
		}
	}
}

func voiceDistanceSq(a, b *client) float64 {
	y := a.Y - b.Y
	return dist(a, b) + y*y
}

type conversation struct {
	Type string  `json:"type"`
	ID   string  `json:"id"`
	Name string  `json:"name"`
	Data string  `json:"data"`
	Gain float64 `json:"gain"`
}

func (w *world) relayConversation(speaker *client, m message, now time.Time) {
	if !speaker.ready || len(m.Data) == 0 {
		return
	}
	audio := m.Type == "voice" || m.Type == "music"
	if audio {
		const maxPCM = 4096
		last := &speaker.lastVoice
		if m.Type == "music" {
			if speaker.Model == "walk" || speaker.riding != "" || speaker.carry != nil && speaker.carry.target == speaker {
				return
			}
			last = &speaker.lastMusic
		}
		if now.Sub(*last) < 40*time.Millisecond || len(m.Data) > base64.StdEncoding.EncodedLen(maxPCM) {
			return
		}
		pcm, err := base64.StdEncoding.DecodeString(m.Data)
		if err != nil || len(pcm) == 0 || len(pcm) > maxPCM {
			return
		}
		*last = now
	} else {
		if now.Sub(speaker.lastText) < 400*time.Millisecond || len(m.Data) > 300 {
			return
		}
		speaker.lastText = now
	}
	packet := conversation{Type: m.Type, ID: speaker.ID, Name: speaker.Name, Data: m.Data}
	for listener := range w.conversationNeighbors(speaker) {
		if listener.muted[speaker.ID] {
			continue
		}
		radius, distance := textRange, dist(speaker, listener)
		if audio {
			// Leave room for clock, movement and traffic packets on a congested socket.
			if len(listener.out) >= cap(listener.out)/2 {
				continue
			}
			radius, distance = voiceRange, voiceDistanceSq(speaker, listener)
		}
		if distance >= radius*radius {
			continue
		}
		packet.Gain = 1 - math.Sqrt(distance)/radius
		send(listener, packet)
	}
}
