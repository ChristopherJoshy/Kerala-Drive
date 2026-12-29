package main

import (
	"encoding/base64"
	"math"
	"time"
)

const voiceRange = 1000.0
const textRange = 25.0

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
	voice := m.Type == "voice"
	if voice {
		const maxPCM = 4096
		if now.Sub(speaker.lastVoice) < 40*time.Millisecond || len(m.Data) > base64.StdEncoding.EncodedLen(maxPCM) {
			return
		}
		pcm, err := base64.StdEncoding.DecodeString(m.Data)
		if err != nil || len(pcm) == 0 || len(pcm) > maxPCM {
			return
		}
		speaker.lastVoice = now
	} else {
		if now.Sub(speaker.lastText) < 400*time.Millisecond || len(m.Data) > 300 {
			return
		}
		speaker.lastText = now
	}
	packet := conversation{Type: m.Type, ID: speaker.ID, Name: speaker.Name, Data: m.Data}
	for _, listener := range w.members {
		if listener == speaker || !listener.active || !listener.ready || listener.conn == nil || listener.muted[speaker.ID] {
			continue
		}
		radius, distance := textRange, dist(speaker, listener)
		if voice {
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
