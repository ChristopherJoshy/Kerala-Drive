package main

import (
	"bytes"
	"crypto/sha256"
	"log"
	"math"
	"time"
)

// Measure the horizontal track between accepted poses. Client clocks and
// odometers never award credit. Bound network jitter with a small bank of
// unused distance rather than a fresh allowance for every packet.
func (c *client) travelStep(m message, now time.Time) float64 {
	seconds := now.Sub(c.moved).Seconds()
	spare := c.travelCredit
	c.travelCredit = 0
	if !c.ready || m.Relocated || m.Model != c.Model || seconds <= 0 || seconds > 1.5 {
		return 0
	}
	limit := 100.0 // fastest player vehicle is rated at 322 km/h
	switch m.Model {
	case "walk":
		limit = 8
	case "bus":
		limit = 32
	}
	speed := max(math.Abs(m.Speed), math.Abs(c.Speed))
	distance := math.Hypot(m.X-c.X, m.Z-c.Z)
	if speed < .05 || speed > limit || math.Abs(m.Y-c.Y) > 4+distance*.8 {
		return 0
	}
	rate := min(limit, speed*1.18+.3)
	budget := rate*seconds + min(spare, rate*.10)
	if distance > budget {
		return 0
	}
	c.travelCredit = min(rate*.10, budget-distance)
	return distance
}

// Pedestrians are simulated locally. Accept a contact only on a continuous
// driving step, inside the swept vehicle, never a client-provided total.
type pedestrianHit struct {
	Seed *uint32 `json:"seed"`
	X    float64 `json:"x"`
	Y    float64 `json:"y"`
	Z    float64 `json:"z"`
	at   time.Time
}

func (c *client) checkRoadHits(m message, now time.Time) {
	s := c.life
	if s == nil || len(m.RoadHits) > len(c.lastPedestrian) || now.Sub(c.moved) > 500*time.Millisecond ||
		now.Before(s.poseUnstable) || c.riding != "" || m.Ride != "" || s.Ticket != nil || s.ride != nil ||
		c.carry != nil && c.carry.target == c || max(math.Abs(c.Speed), math.Abs(m.Speed)) < 9 {
		return
	}
	if m.Model != s.Vehicle && !(m.Model == "bus" && s.Mission != nil && s.Mission.Kind == "bus") {
		return
	}
	dx, dz := m.X-c.X, m.Z-c.Z
	sin, cos := math.Sincos(m.A)
	for _, p := range m.RoadHits {
		if p.Seed == nil {
			continue
		}
		slot := *p.Seed % uint32(len(c.lastPedestrian))
		last := c.lastPedestrian[slot]
		// Two slots are dogs. Fallen people occupy a slot for seven
		// seconds and the same person cannot respawn for thirty.
		age := now.Sub(last.at)
		if slot == 1 || slot == 10 || age < 7*time.Second || age < 30*time.Second && last.Seed != nil && *last.Seed == *p.Seed {
			continue
		}
		x, z := p.X-c.X, p.Z-c.Z
		t := min(1, max(0, (x*dx+z*dz)/(dx*dx+dz*dz)))
		x, z = x-t*dx, z-t*dz
		if math.Abs(p.Y-c.Y-t*(m.Y-c.Y)) > 1.3 || math.Abs(x*cos+z*sin) > 1.6 || math.Abs(x*sin-z*cos) > 3.6 {
			continue
		}
		p.at = now
		c.lastPedestrian[slot] = p
		s.RoadKills++
	}
}

// The existing world lock serializes changes. Once a profile is dirty,
// the next wallet save, disconnect or batched checkpoint commits it.
func (w *world) addTravel(c *client, distance float64) {
	s, id := w.progress, c.profileToken
	if s == nil || id == "" {
		return
	}
	before := s.accounts[id]
	if distance == 0 && (before.Name == c.Name || before.Metres == 0 && before.records == (records{})) {
		return
	}
	after := before
	if after.Vehicle == "" {
		after = c.life.progressProfile()
	}
	after.Name = c.Name
	after.Metres += distance
	after.records = c.life.records
	s.updateRank(id, before, after)
	s.accounts[id], s.pending[id] = after, after
}

func (s *progressJournal) flushDistance() {
	if err := s.save(s.pending); err != nil {
		// The dirty records survive a failed write for retry.
		log.Printf("saving distance totals: %v", err)
	}
}

// An order-statistic treap. Subtree counts give expected logarithmic
// updates and own-rank queries, even across a large group of equal scores.
// Independent portions of a profile digest give a stable tie order and
// heap priority without storing any credentials in the public score rows.
type rankNode struct {
	id          [32]byte
	score       int64
	name        string
	size        int
	left, right *rankNode
}

func (n *rankNode) count() int {
	if n == nil {
		return 0
	}
	return n.size
}
func (n *rankNode) recount() *rankNode {
	n.size = 1 + n.left.count() + n.right.count()
	return n
}
func (n *rankNode) before(o *rankNode) bool {
	return n.score > o.score || n.score == o.score && bytes.Compare(n.id[8:], o.id[8:]) < 0
}

func mergeRanks(a, b *rankNode) *rankNode {
	if a == nil {
		return b
	}
	if b == nil {
		return a
	}
	if bytes.Compare(a.id[:8], b.id[:8]) < 0 {
		a.right = mergeRanks(a.right, b)
		return a.recount()
	}
	b.left = mergeRanks(a, b.left)
	return b.recount()
}
func (n *rankNode) split(key *rankNode) (*rankNode, *rankNode) {
	if n == nil {
		return nil, nil
	}
	if n.before(key) {
		left, right := n.right.split(key)
		n.right = left
		return n.recount(), right
	}
	left, right := n.left.split(key)
	n.left = right
	return left, n.recount()
}
func (n *rankNode) remove(key *rankNode) *rankNode {
	if n == nil {
		return nil
	}
	if n.id == key.id {
		return mergeRanks(n.left, n.right)
	}
	if key.before(n) {
		n.left = n.left.remove(key)
	} else {
		n.right = n.right.remove(key)
	}
	return n.recount()
}

type records struct {
	Caught    int64 `json:"caught,omitempty"`
	Arrests   int64 `json:"arrests,omitempty"`
	RoadKills int64 `json:"roadKills,omitempty"`
}

func (r records) valid() bool {
	return min(r.Caught, r.Arrests, r.RoadKills) >= 0 && max(r.Caught, r.Arrests, r.RoadKills) < 1<<53
}

func (s *progressJournal) updateRank(token string, before, after lifeProgress) {
	if int64(before.Metres) == int64(after.Metres) && before.records == after.records && before.Name == after.Name {
		return
	}
	update := func(root **rankNode, old, score int64) {
		if old == score && (score == 0 || before.Name == after.Name) {
			return
		}
		item := &rankNode{id: sha256.Sum256([]byte(token)), name: after.Name, score: old, size: 1}
		if old > 0 {
			*root = (*root).remove(item)
		}
		if score > 0 {
			item.score = score
			a, b := (*root).split(item)
			*root = mergeRanks(mergeRanks(a, item), b)
		}
	}
	update(&s.ranks, int64(before.Metres), int64(after.Metres))
	update(&s.caught, before.Caught, after.Caught)
	update(&s.arrests, before.Arrests, after.Arrests)
	update(&s.roadKills, before.RoadKills, after.RoadKills)
}
func (n *rankNode) rank(score int64) int {
	// Competition ranking. A tie at #2 leaves the next driver at #4.
	rank := 1
	for n != nil {
		if n.score > score {
			rank += 1 + n.left.count()
			n = n.right
		} else {
			n = n.left
		}
	}
	return rank
}

type rankRow struct {
	Rank   int    `json:"rank"`
	Name   string `json:"name"`
	Score  int64  `json:"score"`
	Metres int64  `json:"metres"`
	You    bool   `json:"you,omitempty"`
}
type ranking struct {
	Top  []rankRow `json:"top"`
	Self *rankRow  `json:"self,omitempty"`
}
type distanceBoard struct {
	Type      string  `json:"type"`
	ranking           // Keep distance at the top level for existing clients.
	Caught    ranking `json:"caught"`
	Arrests   ranking `json:"arrests"`
	RoadKills ranking `json:"roadKills"`
}

func (w *world) leaderboard(c *client) distanceBoard {
	board := distanceBoard{Type: "leaderboard"}
	s := w.progress
	if s == nil {
		s = &progressJournal{}
	}
	me := sha256.Sum256([]byte(c.profileToken))
	profile := s.accounts[c.profileToken]
	table := func(root *rankNode, score int64) ranking {
		rows := ranking{Top: make([]rankRow, 0, 10)}
		if c.profileToken != "" && w.progress != nil {
			rows.Self = &rankRow{Rank: root.rank(score), Name: c.Name, Score: score, You: true}
		}
		var visit func(*rankNode)
		visit = func(n *rankNode) {
			if n == nil || len(rows.Top) >= cap(rows.Top) {
				return
			}
			visit(n.left)
			i := len(rows.Top)
			if i >= cap(rows.Top) {
				return
			}
			rank := i + 1
			if i > 0 && rows.Top[i-1].Score == n.score {
				rank = rows.Top[i-1].Rank
			}
			rows.Top = append(rows.Top, rankRow{Rank: rank, Name: n.name, Score: n.score, You: n.id == me})
			visit(n.right)
		}
		visit(root)
		return rows
	}
	board.ranking = table(s.ranks, int64(profile.Metres))
	if board.Self != nil {
		board.Self.Metres = board.Self.Score
	}
	for i := range board.Top {
		board.Top[i].Metres = board.Top[i].Score
	}
	board.Caught = table(s.caught, profile.Caught)
	board.Arrests = table(s.arrests, profile.Arrests)
	board.RoadKills = table(s.roadKills, profile.RoadKills)
	return board
}
