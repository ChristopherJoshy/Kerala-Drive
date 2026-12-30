package main

import (
	"fmt"
	"maps"
	"math"
	"slices"
	"time"
)

// Each successful purchase, redemption or transfer advances this account's
// version in the same journal record as the wallet. Retried packets carry
// their original version and cannot spend again, including after reconnect.
type marketAccount struct {
	Revision uint64              `json:"revision"`
	Stock    [3]uint8            `json:"stock"`
	Dents    map[string][4]uint8 `json:"dents,omitempty"`
}
type tradeOffer struct {
	ID      string `json:"id"`
	Seller  string `json:"seller"`
	Name    string `json:"name"`
	Item    string `json:"item"`
	Price   int    `json:"price"`
	Expires int64  `json:"expires"`
	Damaged bool   `json:"damaged,omitempty"`
	version uint64
}

var commodityIDs = [...]string{"tea-tin", "cardamom", "coir"}
var commodityPrices = [...]int{75, 145, 95}
var wholesale = [...]string{"chai", "pizza", "dealer"}

func (a marketAccount) valid(owned []string) bool {
	for _, n := range a.Stock {
		if n > 10 {
			return false
		}
	}
	for model := range a.Dents {
		if !slices.Contains(owned, model) {
			return false
		}
	}
	return true
}

func marketReady(c *client, now time.Time) bool {
	return c != nil && c.life != nil && c.lifePoseFresh(now) && math.Abs(c.Speed) < 1 && c.riding == "" &&
		c.life.Mission == nil && c.life.Tea == nil && c.life.Ticket == nil && c.life.Fishing == nil && !c.life.Wanted
}
func (w *world) tradePeer(c *client, id string, now time.Time) *client {
	for _, p := range w.members {
		if p.ID == id && p != c && marketReady(p, now) && voiceDistanceSq(c, p) <= 30*30 &&
			(c.profileToken == "" || p.profileToken == "" || p.profileToken != c.profileToken) {
			return p
		}
	}
	return nil
}
func transferLimit(s *lifeState, item string) int {
	if i := slices.Index(commodityIDs[:], item); i >= 0 && s.Market.Stock[i] > 0 {
		return 2 * commodityPrices[i]
	}
	if v, ok := lifeCars[item]; ok && item != "sundown" && item != s.Vehicle && slices.Contains(s.Owned, item) {
		return v.Price * 2
	}
	return 0
}
func (w *world) marketCommand(c *client, m message, now time.Time) {
	s := c.life
	fail := func(note string) { c.lifeReport(note, nil) }
	if s.Market.Revision != m.Revision {
		fail("Your inventory changed. Check it before trying again.")
		return
	}
	before := lifeChange{c, *s}
	save := func(note string) {
		s.Market.Revision++
		if !w.saveLife(before) {
			fail("Changes not saved. Try again.")
			return
		}
		c.lifeReport(note, nil)
	}
	if m.Action == "dent" {
		// Only record additional damage on the player's own active vehicle.
		// Clients cannot use this path to repair, award credit or hit a peer.
		if m.Model != s.Vehicle || c.Model != s.Vehicle || c.riding != "" || now.Sub(s.lastDent) < 250*time.Millisecond {
			return
		}
		prev := s.Market.Dents[m.Model]
		next := prev
		for i, n := range m.Damage {
			next[i] = max(prev[i], n)
		}
		if next == prev {
			return
		}
		s.lastDent = now
		s.Market.Dents = maps.Clone(s.Market.Dents)
		if s.Market.Dents == nil {
			s.Market.Dents = make(map[string][4]uint8)
		}
		s.Market.Dents[m.Model] = next
		save("")
		return
	}
	if !marketReady(c, now) {
		fail("Park and finish your activity to trade.")
		return
	}
	switch m.Action {
	case "repair":
		if !c.atLifeSite(lifeSites[m.Site], "dealer") || s.Vehicle != m.Model {
			fail("Visit a motor shop with your current car.")
			return
		}
		if s.Market.Dents[m.Model] == [4]uint8{} {
			fail("No damage to repair.")
			return
		}
		const cost = 120
		if s.Balance < cost {
			fail("Repairs cost ₹120.")
			return
		}
		s.Balance -= cost
		s.Market.Dents = maps.Clone(s.Market.Dents)
		delete(s.Market.Dents, m.Model)
		save("Repaired · ₹120")
	case "purchase", "sell":
		site := lifeSites[m.Site]
		i := slices.Index(commodityIDs[:], m.Model)
		if i < 0 || !slices.Contains(wholesale[:], site.Kind) || !c.atLifeSite(site, "") {
			fail("Visit a market counter.")
			return
		}
		price := commodityPrices[i]
		if m.Action == "purchase" {
			if site.Kind != wholesale[i] || s.Market.Stock[i] >= 10 || s.Balance < price {
				fail("Check the supplier, stock limit and your balance.")
				return
			}
			s.Market.Stock[i]++
			s.Balance -= price
			save(fmt.Sprintf("Bought supplies · ₹%d", price))
			return
		}
		if s.Market.Stock[i] == 0 || site.Kind == wholesale[i] {
			fail("Sell your goods at another type of shop.")
			return
		}
		// Never buy above wholesale. Credits created by missions cannot be
		// farmed by cycling between overlapping counters or teleporting.
		price = price * 9 / 10
		s.Market.Stock[i]--
		s.Balance += price
		save(fmt.Sprintf("Sold supplies · ₹%d", price))
	case "offer":
		b := w.tradePeer(c, m.Target, now)
		if b == nil || c.profileToken == "" || b.profileToken == "" {
			fail("Both traders need saved profiles and must park within 30 m.")
			return
		}
		if m.Price < 1 || m.Price > transferLimit(s, m.Model) {
			fail("Choose a spare vehicle or stocked item and a valid price.")
			return
		}
		if o := b.life.Offer; o != nil && o.Expires > now.UnixMilli() {
			fail("This driver already has an offer.")
			return
		}
		if o := s.sale; o != nil && o.version == s.Market.Revision && o.Expires > now.UnixMilli() {
			fail("Wait for the current offer to close.")
			return
		}
		if now.Sub(s.lastOffer) < 5*time.Second {
			fail("Please wait before sending another offer.")
			return
		}
		o := &tradeOffer{key(), c.ID, c.Name, m.Model, m.Price, now.Add(45 * time.Second).UnixMilli(), s.Market.Dents[m.Model] != [4]uint8{}, s.Market.Revision}
		s.lastOffer = now
		s.sale = o
		b.life.Offer = o
		b.lifeReport("Trade offer in the market · 45 seconds", nil)
		c.lifeReport("Offer sent · Expires in 45 seconds", nil)
	case "accept", "decline":
		o := s.Offer
		if o == nil || o.ID != m.Target {
			fail("Offer no longer available.")
			return
		}
		seller := w.tradePeer(c, o.Seller, now)
		if m.Action == "decline" {
			s.Offer = nil
			if seller != nil && seller.life.sale == o {
				seller.life.sale = nil
				seller.lifeReport("Offer declined.", nil)
			}
			fail("Offer declined.")
			return
		}
		if o.Expires <= now.UnixMilli() || seller == nil || seller.life.sale != o || seller.life.Market.Revision != o.version || transferLimit(seller.life, o.Item) < o.Price {
			s.Offer = nil
			fail("Offer expired or seller unavailable.")
			return
		}
		if s.Balance < o.Price {
			fail("Insufficient balance.")
			return
		}
		a := seller.life
		other := lifeChange{seller, *a}
		if i := slices.Index(commodityIDs[:], o.Item); i >= 0 {
			if s.Market.Stock[i] >= 10 {
				fail("No room left for this item.")
				return
			}
			a.Market.Stock[i]--
			s.Market.Stock[i]++
		} else {
			if slices.Contains(s.Owned, o.Item) {
				fail("Already in your garage.")
				return
			}
			// A traded car carries its damage. No in-place writes to slices or
			// maps shared with the rollback copy or the progress journal.
			a.Owned = slices.DeleteFunc(slices.Clone(a.Owned), func(id string) bool { return id == o.Item })
			s.Owned = append(slices.Clone(s.Owned), o.Item)
			if dents, ok := a.Market.Dents[o.Item]; ok {
				s.Market.Dents = maps.Clone(s.Market.Dents)
				if s.Market.Dents == nil {
					s.Market.Dents = make(map[string][4]uint8)
				}
				s.Market.Dents[o.Item] = dents
				a.Market.Dents = maps.Clone(a.Market.Dents)
				delete(a.Market.Dents, o.Item)
			}
		}
		s.Balance -= o.Price
		a.Balance += o.Price
		s.Market.Revision++
		a.Market.Revision++
		a.sale = nil
		s.Offer = nil
		if !w.saveLife(before, other) {
			fail("Trade could not be saved. Nothing exchanged.")
			return
		}
		seller.lifeReport(fmt.Sprintf("Sold · +₹%d", o.Price), nil)
		c.lifeReport(fmt.Sprintf("Purchased · ₹%d", o.Price), nil)
	}
}
