package main

import (
	"encoding/json"
	"math"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestQuestStartsAfterTrafficContact(t *testing.T) {
	w, now := makeWorld(), time.Now()
	c := lifeDriver(t, w, now)
	shop := lifeSites["mattupetty-chai"]
	positionLife(c, shop, "sundown", now)
	runLife(w, c, now, "hit-run", "", "", "")
	runLife(w, c, now.Add(20*time.Millisecond), "chai", shop.ID, "", "")
	if c.life.Mission == nil {
		t.Fatal("player action swallowed by the preceding traffic report")
	}
}

func TestEveryMappedJobSurvivesReconnectAndPaysOnce(t *testing.T) {
	w, now := makeWorld(), time.Now()
	other := lifeDriver(t, w, now)
	for _, site := range lifeMap.Locations {
		if site.Kind != "pizza" && site.Kind != "chai" && site.Kind != "bus" {
			continue
		}
		jobs := []message{{Action: site.Kind, Site: site.ID}}
		if site.Kind == "bus" {
			jobs = nil
			for _, route := range lifeMap.Routes {
				if route.From == site.ID {
					jobs = append(jobs, message{Action: "bus", Site: site.ID, Operator: route.Operator, Target: route.To})
				}
			}
		}
		for _, m := range jobs {
			c := lifeDriver(t, w, now)
			positionLife(c, site, "sundown", now)
			w.lifeCommand(c, m, now)
			job := c.life.Mission
			if job == nil {
				t.Fatalf("job unavailable at %s", site.ID)
			}
			model := c.Model
			if job.Kind == "bus" {
				model = "bus"
			}
			reconnected := false
			for leg := 0; leg < 2 && c.life.Mission != nil; leg++ {
				path := c.life.Mission.Path
				for i := 1; i < len(path); i++ {
					a, b := path[i-1], path[i]
					steps := 1 + int(math.Hypot(b[0]-a[0], b[1]-a[1])/8)
					for k := 1; k <= steps; k++ {
						now = now.Add(500 * time.Millisecond)
						f := float64(k) / float64(steps)
						pose := State{X: a[0] + (b[0]-a[0])*f, Z: a[1] + (b[1]-a[1])*f, Model: model}
						if !c.lifeMoved(&pose, now) {
							t.Fatalf("move rejected during %s", site.ID)
						}
						c.State, c.ready, c.moved = pose, true, now
					}
					if !reconnected && i == len(path)/2 {
						reconnected = true
						progress := c.life.progress
						w.leave(c, now, false)
						now = now.Add(time.Second)
						back := w.join(new(websocket.Conn), c.token, c.Name, now, true, "")
						var welcome struct {
							Profile lifeProfile
							Spawn   *lifePoint
						}
						if err := json.Unmarshal(<-back.out, &welcome); err != nil || welcome.Profile.Mission == nil || back != c || c.life.progress != progress || welcome.Spawn == nil || welcome.Spawn.X != c.X || welcome.Spawn.Z != c.Z {
							t.Fatalf("reconnect did not restore route and position at %s", site.ID)
						}
						jump := State{X: site.X + 10000, Z: site.Z, Model: model}
						if c.lifeMoved(&jump, now) {
							t.Fatal("reconnect allowed a jump across the map")
						}
						if !c.lifeMoved(&c.State, now) {
							t.Fatal("did not accept original position")
						}
						c.ready, c.moved = true, now
					}
				}
				runLife(w, c, now, "complete", "", "", "")
				if c.life.Mission != nil && c.life.Mission.BoardUntil != 0 {
					now = now.Add(4 * time.Second)
					runLife(w, c, now, "complete", "", "", "")
				}
			}
			now = now.Add(time.Second)
			runLife(w, c, now, "complete", "", "", "")
			if c.life.Mission != nil || c.life.Balance != lifeStartingBalance+job.Reward || other.life.Balance != lifeStartingBalance || other.life.Mission != nil {
				t.Fatalf("unexpected reward or other player's state changed for %s %s", site.ID, m.Operator)
			}
			w.leave(c, now, true)
		}
	}
}
