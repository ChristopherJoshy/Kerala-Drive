package main

import (
	"math"
	"slices"
	"strconv"
	"strings"
	"time"
)

type carryClient struct {
	chaos, rideOffer bool
	safeUntil        time.Time

	carry                                *carryLink
	invitedBy                            string
	inviteUntil, lastInvite, travelAfter time.Time
	parked                               *State
	seenCarries                          map[string]carryEvent
}
type carryLink struct {
	npc             string
	seat, grabbed   bool
	until, lastKnot time.Time
	knot            int
	distance        float64

	carrier, target *client
	tied            bool
}
type carryEvent struct {
	Grabbed  bool    `json:"grabbed,omitempty"`
	Knot     int     `json:"knot,omitempty"`
	Distance float64 `json:"distance,omitempty"`
	Type     string  `json:"type"`
	Action   string  `json:"action"`
	ID       string  `json:"id"`
	Target   string  `json:"target"`
	Name     string  `json:"name,omitempty"`
	Parked   *State  `json:"parked,omitempty"`
	X        float64 `json:"x"`
	Y        float64 `json:"y"`
	Z        float64 `json:"z"`
	A        float64 `json:"a"`
}

func (link *carryLink) subject() string {
	if link.target != nil {
		return link.target.ID
	}
	return link.npc
}
func (link *carryLink) expired(now time.Time) bool {
	return !link.carrier.lifePoseFresh(now) || link.target != nil && !link.target.ready || !link.until.IsZero() && !now.Before(link.until)
}
func (link *carryLink) event(action string) carryEvent {
	c := link.carrier
	event := carryEvent{Type: "carry", Action: action, ID: c.ID, Target: link.subject(), Grabbed: link.grabbed, Knot: link.knot, Distance: link.distance, X: c.X, Y: c.Y, Z: c.Z, A: c.A}
	if action == "tie" && c.Model == "walk" {
		event.Parked = c.parked
	}
	return event
}
func (c *client) seeCarry(link *carryLink) {
	action := "hold"
	if link.seat {
		action = "seat"
	} else if link.tied {
		action = "tie"
	}
	old := c.seenCarries[link.carrier.ID]
	if old.Action == action && old.Target == link.subject() && old.Knot == link.knot && (action != "tie" || old.Parked == link.carrier.parked) {
		return
	}
	event := link.event(action)
	if send(c, event) {
		if c.seenCarries == nil {
			c.seenCarries = make(map[string]carryEvent)
		}
		c.seenCarries[event.ID] = event
	}
}

// Send only changes, retrying a dropped event on the next snapshot.
// An observer entering range after consent still sees the attachment.
func (c *client) syncCarries(near []*client) {
	if c.carry != nil {
		c.seeCarry(c.carry)
	}
	for _, p := range near {
		if p.carry != nil && p.carry.carrier == p {
			c.seeCarry(p.carry)
		}
	}
	for id, event := range c.seenCarries {
		if c.carry != nil && c.carry.carrier.ID == id {
			continue
		}
		if slices.ContainsFunc(near, func(p *client) bool { return p.ID == id && p.carry != nil && p.carry.carrier == p }) {
			continue
		}
		if event.Action != "throw" {
			event.Action = "release"
		}
		if send(c, event) {
			delete(c.seenCarries, id)
		}
	}
}
func (w *world) showCarry(link *carryLink) {
	for _, p := range w.members {
		if p.active && p.conn != nil && p.ready && dist(p, link.carrier) < 500*500 {
			p.seeCarry(link)
		}
	}
}
func (w *world) endCarry(c *client, action string, now time.Time) {
	link := c.carry
	if link == nil {
		return
	}
	event := link.event(action)
	link.carrier.carry = nil
	if p := link.target; p != nil {
		p.carry = nil
		p.travelCredit = 0
		p.travelAfter = now.Add(900 * time.Millisecond)
		if link.grabbed {
			p.safeUntil = now.Add(12 * time.Second)
		}
	}
	for _, p := range w.members {
		if _, seen := p.seenCarries[event.ID]; seen {
			if send(p, event) {
				delete(p.seenCarries, event.ID)
			} else {
				p.seenCarries[event.ID] = event
			}
		}
	}
}

func (c *client) canLift(now time.Time) bool {
	s := c.life
	return c.carry == nil && c.Model == "walk" && c.lifePoseFresh(now) && !now.Before(c.travelAfter) &&
		c.riding == "" && (s == nil || s.Ticket == nil && s.ride == nil && s.Mission == nil &&
		s.Fishing == nil && s.Tea == nil && !now.Before(s.poseUnstable))
}
func (c *client) canOffer(now time.Time) bool {
	return c.carry == nil && c.life != nil && c.lifePoseFresh(now) && c.Model == c.life.Vehicle && slices.Contains(c.life.Owned, c.Model) && math.Abs(c.Speed) < 1 && c.riding == "" && c.life.Ticket == nil && c.life.ride == nil && c.life.Mission == nil && !now.Before(c.life.poseUnstable)
}
func (w *world) startCarry(link *carryLink, now time.Time) {
	c, p := link.carrier, link.target
	c.carry, c.invitedBy = link, ""
	if p != nil {
		p.carry, p.invitedBy = link, ""
	}
	if link.grabbed {
		link.until = now.Add(45 * time.Second)
	}
	w.followCarrier(link)
	w.showCarry(link)
}
func (w *world) carryCommand(c *client, m message, now time.Time) {
	fail := func(note string) { send(c, map[string]string{"type": "carry", "action": "error", "message": note}) }
	if m.Action == "chaos" {
		c.chaos = m.Data == "on"
		if !c.chaos && c.carry != nil && c.carry.grabbed {
			w.endCarry(c, "release", now)
		}
		return
	}
	if link := c.carry; link != nil {
		other := link.subject()
		if c == link.target {
			other = link.carrier.ID
		}
		if m.Target != "" && m.Target != other {
			return
		}
		if link.expired(now) {
			w.endCarry(c, "release", now)
			return
		}
		if m.Action == "release" && (c == link.carrier || !link.grabbed) {
			w.endCarry(c, "release", now)
			return
		}
		if m.Action == "knot" && link.tied && link.grabbed && c == link.target {
			if now.Sub(link.lastKnot) < 140*time.Millisecond || int(m.Seq) != link.knot {
				return
			}
			link.lastKnot = now
			if m.Data == "ADDA"[link.knot:link.knot+1] {
				link.knot++
			} else {
				link.knot = 0
			}
			if link.knot == 4 {
				w.endCarry(c, "release", now)
			} else {
				w.showCarry(link)
			}
			return
		}
		if link.carrier != c || c.Model != "walk" || link.seat {
			fail("Only the carrier can do that on foot.")
			return
		}
		if m.Action == "throw" && !link.tied {
			link.distance = math.Max(1.5, math.Min(8, m.Speed))
			w.endCarry(c, "throw", now)
		} else if m.Action == "tie" && !link.tied && c.activeCarNearby() {
			if c.life.Balance < 100 {
				fail("A roof strap costs ₹100.")
				return
			}
			change := lifeChange{c, *c.life}
			c.life.Balance -= 100
			if !w.saveLife(change) {
				fail("Couldn't buy the strap. Your balance is unchanged.")
				return
			}
			link.tied = true
			w.followCarrier(link)
			w.showCarry(link)
			c.lifeReport("Roof strap · ₹100", nil)
		} else if m.Action == "tie" && !link.tied {
			fail("Stand within 5 m of your parked car.")
		} else {
			fail("Release your passenger first.")
		}
		return
	}
	if m.Action == "release" {
		if c.invitedBy == m.Target {
			c.invitedBy = ""
		}
		return
	}
	if m.Action == "pickup" {
		seed, err := strconv.ParseUint(strings.TrimPrefix(m.Target, "npc:"), 10, 32)
		if !c.canLift(now) || err != nil || "npc:"+strconv.FormatUint(seed, 10) != m.Target || math.Hypot(c.X-m.X, c.Z-m.Z) > 2.6 || math.Abs(c.Y-m.Y) > 2.5 {
			fail("Walk closer to them.")
			return
		}
		for _, p := range w.members {
			if p.carry != nil && p.carry.npc == m.Target {
				fail("Already carried.")
				return
			}
		}
		w.startCarry(&carryLink{carrier: c, npc: m.Target}, now)
		return
	}
	if len(m.Target) != 8 || m.Target == c.ID {
		return
	}
	carrier, passenger := c, (*client)(nil)
	for _, p := range w.members {
		if p.ID == m.Target {
			passenger = p
			break
		}
	}
	if passenger == nil {
		fail("Player unavailable.")
		return
	}
	offer := m.Action == "offer"
	if m.Action == "accept" {
		if c.invitedBy != m.Target || !now.Before(c.inviteUntil) {
			fail("This invitation has expired.")
			return
		}
		offer = c.rideOffer
		c.invitedBy = ""
		carrier, passenger = passenger, c
	} else if m.Action != "ask" && !offer {
		return
	}
	radius := 3.
	if offer {
		radius = 5
	}
	if !passenger.canLift(now) || offer && !carrier.canOffer(now) || !offer && !carrier.canLift(now) ||
		voiceDistanceSq(carrier, passenger) > radius*radius || carrier.muted[passenger.ID] || passenger.muted[carrier.ID] {
		fail("Move closer, stop and finish active jobs first.")
		return
	}
	if m.Action == "accept" {
		w.startCarry(&carryLink{carrier: carrier, target: passenger, seat: offer}, now)
		return
	}
	if now.Sub(c.lastInvite) < 2*time.Second {
		return
	}
	c.lastInvite = now
	if !offer && c.chaos && passenger.chaos {
		if now.Before(passenger.safeUntil) {
			fail("Give them a head start!")
			return
		}
		w.startCarry(&carryLink{carrier: c, target: passenger, grabbed: true}, now)
		return
	}
	if passenger.invitedBy != "" && now.Before(passenger.inviteUntil) {
		fail("This player already has an invitation.")
		return
	}
	action := "invite"
	if offer {
		action = "rideInvite"
	}
	if send(passenger, carryEvent{Type: "carry", Action: action, Target: c.ID, Name: c.Name}) {
		passenger.invitedBy = c.ID
		passenger.rideOffer = offer
		passenger.inviteUntil = now.Add(12 * time.Second)
	}
}

func (c *client) activeCarNearby() bool {
	return c.parked != nil && c.life != nil && c.parked.Model == c.life.Vehicle &&
		slices.Contains(c.life.Owned, c.parked.Model) && math.Hypot(c.X-c.parked.X, c.Z-c.parked.Z) <= 5 && math.Abs(c.Y-c.parked.Y) < 2.5
}

// Remember the last accepted driving pose when the owner steps out.
func (c *client) noteParking(m message) {
	if m.Relocated || m.Model != "walk" {
		c.parked = nil
		return
	}
	if c.life != nil && c.Model == c.life.Vehicle && c.riding == "" {
		parked := c.State
		c.parked = &parked
	}
}
func (c *client) canCarryTo(m message, now time.Time) bool {
	if m.Relocated || m.Ride != "" || !c.lifePoseFresh(now) || math.Abs(m.Y-c.Y) > 5 {
		return false
	}
	speed := 8.
	if c.carry.seat {
		if c.life == nil || m.Model != c.life.Vehicle {
			return false
		}
		speed = 100
	} else if c.carry.tied {
		if c.life == nil {
			return false
		}
		if m.Model == "walk" {
			if c.Model != "walk" {
				return c.Model == c.life.Vehicle && math.Hypot(m.X-c.X, m.Z-c.Z) <= 5
			}
			return c.activeCarNearby() && math.Hypot(m.X-c.parked.X, m.Z-c.parked.Z) <= 5
		}
		if m.Model != c.life.Vehicle {
			return false
		}
		if c.Model == "walk" {
			return c.activeCarNearby() && math.Hypot(m.X-c.parked.X, m.Z-c.parked.Z) < 2
		}
		speed = 100
	} else if m.Model != "walk" {
		return false
	}
	return math.Hypot(m.X-c.X, m.Z-c.Z) <= 2+speed*now.Sub(c.moved).Seconds()
}
func (w *world) followCarrier(link *carryLink) {
	c, p := link.carrier, link.target
	if p == nil {
		return
	}
	// Client animation supplies the shoulder, roof and throwing offsets.
	// Neither the odometer nor a passenger's delivery route gains progress.
	p.State = State{X: c.X, Y: c.Y, Z: c.Z, A: c.A, Model: "walk"}
	if link.tied && c.parked != nil {
		p.X, p.Y, p.Z, p.A = c.parked.X, c.parked.Y, c.parked.Z, c.parked.A
	}
	p.moved, p.stamp = c.moved, c.stamp
	w.updateVoicePosition(p, p.X, p.Z)
}
