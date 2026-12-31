package main

import (
	"encoding/json"
	"math"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func distanceWorld(t *testing.T, path string) *world {
	t.Helper()
	w := makeWorld()
	store, err := openProgressJournal(path)
	if err != nil {
		t.Fatal(err)
	}
	w.progress = store
	t.Cleanup(func() { store.file.Close() })
	return w
}

func TestTravelAcceptsOnlyContinuousMovement(t *testing.T) {
	now := time.Now()
	c := &client{ready: true}
	c.Model, c.Speed, c.moved = "sundown", 20, now
	for _, q := range []struct {
		mode         string
		speed, delta float64
		ms           int
		teleport     bool
		want         float64
	}{
		{"sundown", 20, 1, 50, false, 1},
		{"sundown", 20, -1, 50, false, 1},
		{"sundown", 20, 18, 50, false, 0},
		{"sundown", 20, 1, 50, true, 0},
		{"sundown", 20, 1, 2000, false, 0},
		{"sundown", 20, 1, 0, false, 0},
		{"sundown", 150, 7, 50, false, 0},
		{"walk", 1, .1, 50, false, 0},
	} {
		move := message{State: State{X: q.delta, Model: q.mode, Speed: q.speed}, Relocated: q.teleport, Stamp: now.Add(4 * time.Hour).UnixMilli()}
		if got := c.travelStep(move, now.Add(time.Duration(q.ms)*time.Millisecond)); got != q.want {
			t.Fatalf("%+v: %.3f", q, got)
		}
	}
	c.Model, c.Speed = "walk", 3
	if got := c.travelStep(message{State: State{X: .15, Model: "walk", Speed: 3}}, now.Add(50*time.Millisecond)); got != .15 {
		t.Fatal(got)
	}
}

func TestLeaderboardRosterTiesPrivacyAndOwnRank(t *testing.T) {
	w := distanceWorld(t, filepath.Join(t.TempDir(), "progress"))
	now := time.Now()
	var players []*client
	for i := 0; i < 30; i++ {
		c := lifeDriver(t, w, now)
		players = append(players, c)
		w.addTravel(c, float64(i/2+1)+float64(i%2)*.75)
	}
	me := players[0]
	w.receive(me, message{Type: "leaderboard"})
	data := <-me.out
	var board distanceBoard
	if err := json.Unmarshal(data, &board); err != nil {
		t.Fatal(err)
	}
	if len(board.Top) != 10 || board.Self.Rank != 29 || board.Self.Metres != 1 {
		t.Fatalf("%s", data)
	}
	for i, row := range board.Top {
		if row.Rank != 1+(i/2)*2 || row.You {
			t.Fatal(row)
		}
	}
	for _, p := range players {
		if strings.Contains(string(data), p.profileToken) || strings.Contains(string(data), p.token) {
			t.Fatal("private token in leaderboard")
		}
	}
	w.addTravel(me, 20)
	w.receive(me, message{Type: "rename", Name: "Asha"})
	if b := w.leaderboard(me); b.Self.Rank != 1 || !b.Top[0].You || b.Top[0].Name != "Asha" || w.progress.ranks.count() != 30 {
		t.Fatal(b)
	}
}

func TestTravelDisconnectHoldAndServerRestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "progress")
	w := distanceWorld(t, path)
	now := time.Now()
	c := lifeDriver(t, w, now)
	move := func(x float64) { w.receive(c, message{Type: "move", State: State{X: x, Model: "sundown", Speed: 10}}) }
	move(6500)
	c.moved = time.Now().Add(-time.Second)
	move(6510.75)
	move(50000)
	c.moved = time.Now().Add(-time.Second)
	move(50010.5)
	if got := w.leaderboard(c).Self.Metres; got != 21 {
		t.Fatalf("unexpected travel %d", got)
	}
	w.leave(c, now, false)
	back := w.join(new(websocket.Conn), "", "Back", now.Add(time.Second), true, c.profileToken)
	if c != back {
		t.Fatal("hold lost")
	}
	move(80000)
	if got := w.leaderboard(c).Self.Metres; got != 21 {
		t.Fatal("rejoin credited warp", got)
	}
	c.life.Balance += 100
	before := *c.life
	c.life.Balance++
	if !w.saveLife(lifeChange{c, before}) {
		t.Fatal("wallet save failed")
	}
	w.leave(c, now.Add(2*time.Second), true)
	if err := w.progress.file.Close(); err != nil {
		t.Fatal(err)
	}
	restored := distanceWorld(t, path)
	if p := restored.progress.accounts[c.profileToken]; math.Abs(p.Metres-21.25) > .001 || p.Name != "Back" || p.Balance != c.life.Balance {
		t.Fatal(p)
	}
	next := lifeDriver(t, restored, now)
	if b := restored.leaderboard(next); b.Top[0].Name != "Back" || b.Self.Rank != 2 {
		t.Fatal(b)
	}
}

func TestArrestRanksCommitWithFineAndSurviveRestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "profiles")
	w, now := distanceWorld(t, path), time.Now()
	officer, suspect := lifeDriver(t, w, now), lifeDriver(t, w, now)
	station := lifeSites["alappuzha-police"]
	positionLife(officer, station, "walk", now)
	positionLife(suspect, station, "sundown", now)
	officer.life.Police = true
	suspect.life.Balance = 0
	suspect.lifeWanted(now)
	w.progress.broken = true
	runLife(w, officer, now, "arrest", "", suspect.ID, "")
	if !suspect.life.Wanted || officer.life.Arrests != 0 || suspect.life.Caught != 0 || w.progress.caught.count() != 0 || w.progress.arrests.count() != 0 {
		t.Fatal("failed transaction counted an arrest")
	}
	w.progress.broken = false
	runLife(w, officer, now.Add(time.Second), "arrest", "", suspect.ID, "")
	runLife(w, officer, now.Add(2*time.Second), "arrest", "", suspect.ID, "")
	w.receive(officer, message{Type: "rename", Name: "Arun"})
	w.leave(officer, now.Add(3*time.Second), true)
	if err := w.progress.file.Close(); err != nil {
		t.Fatal(err)
	}
	w = distanceWorld(t, path)
	back := w.join(new(websocket.Conn), "", "Arun", now, true, officer.profileToken)
	board := w.leaderboard(back)
	if len(board.Top) != 0 || len(board.Caught.Top) != 1 || board.Caught.Top[0].Score != 1 || board.Caught.Top[0].You || board.Arrests.Self.Score != 1 || len(board.Arrests.Top) != 1 || board.Arrests.Top[0].Name != "Arun" || !board.Arrests.Top[0].You || back.life.Arrests != 1 {
		t.Fatalf("bad arrest totals after restart: %+v", board)
	}
}

func TestRoadKillsRequirePlausibleDrivingAndUniquePeople(t *testing.T) {
	path := filepath.Join(t.TempDir(), "profiles")
	w, now := distanceWorld(t, path), time.Now()
	c := lifeDriver(t, w, now)
	hit := func(seed uint32, x, y, z float64) pedestrianHit { return pedestrianHit{Seed: &seed, X: x, Y: y, Z: z} }
	step := func(speed float64, teleport bool, ride string, hits ...pedestrianHit) {
		c.ready = true
		c.State = State{Model: "sundown", Speed: speed}
		c.moved = time.Now().Add(-100 * time.Millisecond)
		w.receive(c, message{Type: "move", Relocated: teleport, Ride: ride, State: State{Z: -.7, Speed: speed, Model: "sundown"}, RoadHits: hits})
	}
	a, b := hit(2, 0, 0, -2), hit(3, 0, 0, -2)
	step(8, false, "", a)
	step(12, true, "", a)
	step(12, false, "ride", a)
	step(12, false, "", hit(5, 0, 5, -2), hit(6, 30, 0, -2), hit(1, 0, 0, -2), hit(10, 0, 0, -2), pedestrianHit{})
	if c.life.RoadKills != 0 {
		t.Fatal("awarded invalid hits")
	}
	c.life.Pursuits = false
	step(12, false, "", a, a, b)
	step(12, false, "", a, b)
	w.receive(c, message{Type: "leaderboard"})
	body := <-c.out
	var board distanceBoard
	if err := json.Unmarshal(body, &board); err != nil {
		t.Fatal(err)
	}
	if board.RoadKills.Self.Score != 2 || len(board.RoadKills.Top) != 1 || !board.RoadKills.Top[0].You ||
		strings.Contains(string(body), c.profileToken) || strings.Contains(string(body), "seed") {
		t.Fatalf("bad road kills board %s", body)
	}
	before := *c.life
	c.life.Balance++
	if !w.saveLife(lifeChange{c, before}) {
		t.Fatal("wallet save")
	}
	if err := w.progress.file.Close(); err != nil {
		t.Fatal(err)
	}
	w = distanceWorld(t, path)
	back := w.join(new(websocket.Conn), "", "Maya", now, true, c.profileToken)
	if b := w.leaderboard(back); b.RoadKills.Self.Score != 2 || b.RoadKills.Top[0].Name != "Maya" || back.life.RoadKills != 2 {
		t.Fatal("lost kills after wallet update or rejoin")
	}
}

func TestIncidentTiesAndOwnRankOutsideTopTen(t *testing.T) {
	w := distanceWorld(t, filepath.Join(t.TempDir(), "profiles"))
	me := lifeDriver(t, w, time.Now())
	for i := 0; i < 13; i++ {
		c := lifeDriver(t, w, time.Now())
		before := *c.life
		n := int64(i/2 + 1)
		c.life.records = records{Caught: n, Arrests: n, RoadKills: n}
		if !w.saveLife(lifeChange{c, before}) {
			t.Fatal("save")
		}
	}
	b := w.leaderboard(me)
	for _, board := range []ranking{b.Arrests, b.Caught, b.RoadKills} {
		if len(board.Top) != 10 || board.Self.Rank != 14 || board.Top[1].Rank != 2 || board.Top[2].Rank != 2 || board.Top[3].Rank != 4 {
			t.Fatalf("wrong order or tie rank %+v", board)
		}
	}
}
