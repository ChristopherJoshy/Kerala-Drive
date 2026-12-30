package main

import (
	"encoding/json"
	"math"
	"testing"
	"time"
)

func TestVoiceRangeAcrossGridAndRoles(t *testing.T) {
	w, now := makeWorld(), time.Now()
	speaker := add(w, now)
	w.receive(speaker, message{Type: "move", State: State{X: 29, Model: "walk"}})
	speaker.Name = "Voice Driver"
	var listeners []*client
	for i := 0; i < 120; i++ {
		p := add(w, now)
		w.receive(p, message{Type: "move", State: State{X: 55 + float64(i)*.02, Model: "bus"}})
		listeners = append(listeners, p)
	}
	distant := add(w, now)
	w.receive(distant, message{Type: "move", State: State{X: 53, Y: 18, Model: "gt"}})
	muted := listeners[0]
	muted.muted[speaker.ID] = true
	w.relayConversation(speaker, message{Type: "voice", Data: "gICA"}, now)
	if len(muted.out) != 0 || len(distant.out) != 0 {
		t.Fatal("voice passed the mute or 3D range check")
	}
	for _, listener := range listeners[1:] {
		if len(listener.out) != 1 {
			t.Fatalf("listener at %.0f m received %d messages", listener.X, len(listener.out))
		}
		var packet conversation
		if err := json.Unmarshal(<-listener.out, &packet); err != nil || packet.Type != "voice" || packet.ID != speaker.ID || packet.Name != speaker.Name || packet.Data != "gICA" || math.Abs(packet.Gain-(1-(listener.X-speaker.X)/voiceRange)) > .00001 {
			t.Fatalf("invalid voice packet: %#v (%v)", packet, err)
		}
	}
	w.relayConversation(speaker, message{Type: "say", Data: "Hello"}, now)
	for _, listener := range listeners {
		if len(listener.out) != 0 {
			t.Fatal("text exceeded its local range")
		}
	}
}

func TestVoiceRelayWithManySpeakersAndBackpressure(t *testing.T) {
	w, now := makeWorld(), time.Now()
	listener := add(w, now)
	w.receive(listener, message{Type: "move", State: State{Model: "gt"}})
	for i := 0; i < 24; i++ {
		speaker := add(w, now)
		w.receive(speaker, message{Type: "move", State: State{Model: "gt"}})
		w.relayConversation(speaker, message{Type: "voice", Data: "gICA"}, now)
		if len(listener.out) != 1 {
			t.Fatalf("speaker %d was excluded", i)
		}
		<-listener.out
	}
	for len(listener.out) < cap(listener.out)/2 {
		listener.out <- []byte("queued")
	}
	speaker := add(w, now)
	w.receive(speaker, message{Type: "move", State: State{Model: "gt"}})
	w.relayConversation(speaker, message{Type: "voice", Data: "gICA"}, now)
	if len(listener.out) != cap(listener.out)/2 {
		t.Fatal("voice filled room reserved for gameplay updates")
	}
	if !send(listener, map[string]any{"type": "clock"}) {
		t.Fatal("voice prevented sending a clock update")
	}
}
