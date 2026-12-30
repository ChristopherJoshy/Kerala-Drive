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

// The existing world lock serializes changes. Once a profile is dirty,
// the next wallet save, disconnect or batched checkpoint commits it.
func (w *world) addTravel(c *client, distance float64) {
	s, id := w.progress, c.profileToken
	if s == nil || id == "" {
		return
	}
	before := s.accounts[id]
	if distance == 0 && (before.Metres == 0 || before.Name == c.Name) {
		return
	}
	after := before
	if after.Vehicle == "" {
		after = c.life.progressProfile()
	}
	after.Name = c.Name
	after.Metres += distance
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
type distanceNode struct {
	id          [32]byte
	metres      int64
	name        string
	size        int
	left, right *distanceNode
}

func (n *distanceNode) count() int {
	if n == nil {
		return 0
	}
	return n.size
}
func (n *distanceNode) recount() *distanceNode {
	n.size = 1 + n.left.count() + n.right.count()
	return n
}
func (n *distanceNode) before(o *distanceNode) bool {
	return n.metres > o.metres || n.metres == o.metres && bytes.Compare(n.id[8:], o.id[8:]) < 0
}

func mergeRanks(a, b *distanceNode) *distanceNode {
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
func (n *distanceNode) split(key *distanceNode) (*distanceNode, *distanceNode) {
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
func (n *distanceNode) remove(key *distanceNode) *distanceNode {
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
func (s *progressJournal) updateRank(token string, before, after lifeProgress) {
	old, score := int64(before.Metres), int64(after.Metres)
	if score == 0 || old == score && before.Name == after.Name {
		return
	}
	item := &distanceNode{id: sha256.Sum256([]byte(token)), name: after.Name, metres: old, size: 1}
	if old > 0 {
		s.ranks = s.ranks.remove(item)
	}
	item.metres = score
	a, b := s.ranks.split(item)
	s.ranks = mergeRanks(mergeRanks(a, item), b)
}
func (n *distanceNode) rank(score int64) int {
	// Competition ranking. A tie at #2 leaves the next driver at #4.
	rank := 1
	for n != nil {
		if n.metres > score {
			rank += 1 + n.left.count()
			n = n.right
		} else {
			n = n.left
		}
	}
	return rank
}

type distanceRow struct {
	Rank   int    `json:"rank"`
	Name   string `json:"name"`
	Metres int64  `json:"metres"`
	You    bool   `json:"you,omitempty"`
}
type distanceBoard struct {
	Type string        `json:"type"`
	Top  []distanceRow `json:"top"`
	Self *distanceRow  `json:"self,omitempty"`
}

func (w *world) leaderboard(c *client) distanceBoard {
	board := distanceBoard{Type: "leaderboard", Top: make([]distanceRow, 0, 10)}
	s := w.progress
	if s == nil {
		return board
	}
	me := sha256.Sum256([]byte(c.profileToken))
	if c.profileToken != "" {
		score := int64(s.accounts[c.profileToken].Metres)
		board.Self = &distanceRow{s.ranks.rank(score), c.Name, score, true}
	}
	var visit func(*distanceNode)
	visit = func(n *distanceNode) {
		if n == nil || len(board.Top) >= cap(board.Top) {
			return
		}
		visit(n.left)
		i := len(board.Top)
		if i >= cap(board.Top) {
			return
		}
		rank := i + 1
		if i > 0 && board.Top[i-1].Metres == n.metres {
			rank = board.Top[i-1].Rank
		}
		board.Top = append(board.Top, distanceRow{rank, n.name, n.metres, n.id == me})
		visit(n.right)
	}
	visit(s.ranks)
	return board
}
