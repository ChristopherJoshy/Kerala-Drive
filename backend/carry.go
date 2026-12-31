package main

import (
	"math"
	"slices"
	"strconv"
	"strings"
	"time"
)

type carryClient struct {
	chaos, rideOffer, liftRequest bool
	passengers                    [3]*carryLink
	safeUntil                     time.Time

	carry                                *carryLink
	invitedBy                            string
	inviteUntil, lastInvite, travelAfter time.Time
	parked                               *State
	seenCarries                          map[string]carryEvent
}
type carryLink struct {
	npc             string
	seat, grabbed   bool
	slot            int
	until, lastKnot time.Time
	knot            int
	distance        float64

	carrier, target *client
	tied            bool
	anchor          *State
}
type carryEvent struct {
	Ritual   bool    `json:"ritual,omitempty"`
	Seat     int     `json:"seat,omitempty"`
	Grabbed  bool    `json:"grabbed,omitempty"`
	Knot     int     `json:"knot,omitempty"`
	Distance float64 `json:"distance,omitempty"`
	Type     string  `json:"type"`
	Action   string  `json:"action"`
	ID       string  `json:"id"`
	Target   string  `json:"target"`
	Name     string  `json:"name,omitempty"`
	Anchor   *State  `json:"anchor,omitempty"`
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
	event := carryEvent{Type: "carry", Seat: link.slot, Action: action, ID: c.ID, Target: link.subject(), Grabbed: link.grabbed, Knot: link.knot, Distance: link.distance, X: c.X, Y: c.Y, Z: c.Z, A: c.A}
	if link.anchor != nil {
		event.Anchor = link.anchor
	} else if action == "tie" && c.Model == "walk" {
		event.Parked = c.parked
	}
	return event
}

// The driver can own several seat links simultaneously. Other carries
// remain exclusive, identified by their carrier as before.
func (e carryEvent) key() string {
	if e.Seat > 0 {
		return e.ID + ":" + e.Target
	}
	return e.ID
}
func (c *client) seeCarry(link *carryLink) {
	action := "hold"
	if link.seat {
		action = "seat"
	} else if link.tied {
		action = "tie"
	}
	event := link.event(action)
	old := c.seenCarries[event.key()]
	if old.Action == action && old.Target == link.subject() && old.Knot == link.knot && (action != "tie" || link.anchor != nil || old.Parked == link.carrier.parked) {
		return
	}
	if send(c, event) {
		if c.seenCarries == nil {
			c.seenCarries = make(map[string]carryEvent)
		}
		c.seenCarries[event.key()] = event
	}
}

// Send only changes, retrying a dropped event on the next snapshot.
// An observer entering range after consent still sees the attachment.
func (c *client) syncCarries(near []*client) {
	if c.carry != nil {
		c.seeCarry(c.carry)
	}
	for _, l := range c.passengers {
		if l != nil {
			c.seeCarry(l)
		}
	}
	for _, p := range near {
		for _, l := range p.passengers {
			if l != nil {
				c.seeCarry(l)
			}
		}
		if p.carry != nil && p.carry.carrier == p {
			c.seeCarry(p.carry)
		}
	}
	for id, event := range c.seenCarries {
		matches := func(p *client) bool {
			if p.ID != event.ID {
				return false
			}
			if event.Seat > 0 {
				l := p.passengers[event.Seat-1]
				return l != nil && l.subject() == event.Target
			}
			return p.carry != nil && p.carry.carrier == p && p.carry.subject() == event.Target
		}
		if matches(c) || c.carry != nil && c.carry.target == c && c.carry.carrier.ID == event.ID || slices.ContainsFunc(near, matches) {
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
	if action == "ritual" {
		event.Action, event.Ritual = "release", true
	}
	if link.seat {
		link.carrier.passengers[link.slot-1] = nil
	} else {
		link.carrier.carry = nil
	}
	if p := link.target; p != nil {
		p.carry = nil
		p.travelCredit = 0
		p.travelAfter = now.Add(900 * time.Millisecond)
		if link.grabbed {
			p.safeUntil = now.Add(12 * time.Second)
		}
	}
	for _, p := range w.members {
		if _, seen := p.seenCarries[event.key()]; seen {
			if send(p, event) {
				delete(p.seenCarries, event.key())
			} else {
				p.seenCarries[event.key()] = event
			}
		}
	}
}

func (c *client) canLift(now time.Time) bool {
	s := c.life
	return c.carry == nil && c.health(now) > 0 && c.Model == "walk" && c.lifePoseFresh(now) && !now.Before(c.travelAfter) &&
		c.riding == "" && (s == nil || s.Ticket == nil && s.ride == nil && s.Mission == nil &&
		s.Fishing == nil && s.Tea == nil && !now.Before(s.poseUnstable))
}
func (w *world) emptySeats(c *client, now time.Time) {
	for _, l := range c.passengers {
		if l != nil {
			w.endCarry(l.target, "release", now)
		}
	}
}
func (c *client) openSeat() int {
	for i, l := range c.passengers {
		if l == nil {
			return i + 1
		}
	}
	return 0
}
func (c *client) canOffer(now time.Time) bool {
	return c.carry == nil && c.openSeat() != 0 && c.health(now) > 0 && c.life != nil && c.lifePoseFresh(now) && c.Model == c.life.Vehicle && slices.Contains(c.life.Owned, c.Model) && math.Abs(c.Speed) < 1 && c.riding == "" && c.life.Ticket == nil && c.life.ride == nil && c.life.Mission == nil && !now.Before(c.life.poseUnstable)
}
func (w *world) startCarry(link *carryLink, now time.Time) {
	c, p := link.carrier, link.target
	if link.seat {
		link.slot = c.openSeat()
		if link.slot == 0 {
			return
		}
		c.passengers[link.slot-1] = link
	} else {
		c.carry = link
	}
	c.invitedBy = ""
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
		if m.Action == "ritual" {
			if reason := w.summon(c, now); reason != "" {
				fail(reason)
			}
			return
		}
		if m.Action == "throw" && !link.tied {
			link.distance = math.Max(1.5, math.Min(8, m.Speed))
			w.endCarry(c, "throw", now)
		} else if m.Action == "tie" && !link.tied && c.life != nil {
			var anchor *State
			if m.Data == "anchor" {
				// The browser owns streamed object geometry. Limit the attachment to
				// arm's reach of the carrier, never a free-form player relocation.
				if !(math.Hypot(m.X-c.X, m.Z-c.Z) <= 2.8 && math.Abs(m.Y-c.Y) < 1.6) {
					fail("Stand beside a tree, post or wall.")
					return
				}
				anchor = &State{X: m.X, Y: m.Y, Z: m.Z, A: c.A}
			} else if !c.activeCarNearby() {
				fail("Stand within 5 m of your parked car.")
				return
			}
			if c.life.Balance < 100 {
				fail("A strap costs ₹100.")
				return
			}
			change := lifeChange{c, *c.life}
			c.life.Balance -= 100
			if !w.saveLife(change) {
				fail("Couldn't buy the strap. Your balance is unchanged.")
				return
			}
			link.tied = true
			link.anchor = anchor
			w.followCarrier(link)
			w.showCarry(link)
			c.lifeReport("Strap · ₹100", nil)
		} else if m.Action == "tie" && !link.tied {
			fail("Stand within 5 m of your parked car.")
		} else {
			fail("Release your passenger first.")
		}
		return
	}
	if m.Action == "release" {
		if m.Target == "" {
			w.emptySeats(c, now)
		}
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
	request := m.Action == "request"
	if m.Action == "accept" {
		if c.invitedBy != m.Target || !now.Before(c.inviteUntil) {
			fail("This invitation has expired.")
			return
		}
		offer = c.rideOffer
		request = c.liftRequest
		c.invitedBy = ""
		carrier, passenger = passenger, c
	} else if m.Action != "ask" && !offer && !request {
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
		if request {
			carrier, passenger = passenger, carrier
		}
		w.startCarry(&carryLink{carrier: carrier, target: passenger, seat: offer}, now)
		return
	}
	if now.Sub(c.lastInvite) < 2*time.Second {
		return
	}
	c.lastInvite = now
	if !offer && !request && c.chaos && passenger.chaos {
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
	if request {
		action = "liftInvite"
	}
	if offer {
		action = "rideInvite"
	}
	if send(passenger, carryEvent{Type: "carry", Action: action, Target: c.ID, Name: c.Name}) {
		passenger.invitedBy = c.ID
		passenger.rideOffer = offer
		passenger.liftRequest = request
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
	if c.carry.anchor != nil {
		a := c.carry.anchor
		if m.Model != "walk" || math.Hypot(m.X-a.X, m.Z-a.Z) > 8 || math.Abs(m.Y-a.Y) > 4 {
			return false
		}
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
	if a := link.anchor; a != nil {
		p.X, p.Y, p.Z, p.A = a.X, a.Y, a.Z, a.A
	} else if link.tied && c.parked != nil {
		p.X, p.Y, p.Z, p.A = c.parked.X, c.parked.Y, c.parked.Z, c.parked.A
	}
	if link.seat {
		// Keep each person's hit volume and proximity audio on their own side.
		lateral, back := -.42, 0.
		if link.slot > 1 {
			back = .82
		}
		if link.slot == 3 {
			lateral = .42
		}
		p.X += math.Cos(c.A)*lateral - math.Sin(c.A)*back
		p.Z += math.Sin(c.A)*lateral + math.Cos(c.A)*back
	}
	p.moved, p.stamp = c.moved, c.stamp
	w.updateVoicePosition(p, p.X, p.Z)
}
