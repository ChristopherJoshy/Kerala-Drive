package main

import (
	"encoding/json"
	"testing"
	"time"
)

func TestGestureAllowlistIncludesEmotesAndExcludesCombat(t *testing.T) {
	w, now := makeWorld(), time.Now()
	a, b := carryPair(t, w, now)
	a.moved, b.moved = now, now

	w.gesture(a, message{Action: "punch"}, now)
	if len(b.out) != 0 {
		t.Fatal("combat gesture was broadcast")
	}
	w.gesture(a, message{Action: "cheer"}, now)
	if len(b.out) != 1 {
		t.Fatal("celebration emote was not broadcast")
	}
	var got message
	if err := json.Unmarshal(<-b.out, &got); err != nil || got.Type != "gesture" || got.Action != "cheer" {
		t.Fatalf("unexpected emote event: %+v, error %v", got, err)
	}
}
