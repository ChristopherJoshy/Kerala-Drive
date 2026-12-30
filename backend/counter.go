package main

import (
	"fmt"
	"math/rand/v2"
	"time"
)

// The server owns the ticket, preparation sequence, timing and payment.
// Menu prices total ₹230. Finishing the three courses pays a ₹70 shift
// bonus. Leaving early keeps only completed sales.
type teaOrder struct {
	Customer string   `json:"customer"`
	Recipe   string   `json:"recipe"`
	Price    int      `json:"price"`
	Steps    []string `json:"steps"`
	Step     int      `json:"step"`
	ReadyAt  int64    `json:"readyAt"`
	TipUntil int64    `json:"tipUntil"`
	Tip      int      `json:"tip"`
}
type teaShift struct {
	Site    string   `json:"site"`
	Served  int      `json:"served"`
	Total   int      `json:"total"`
	Reward  int      `json:"reward"`
	Earned  int      `json:"earned"`
	Order   teaOrder `json:"order"`
	tickets [3]teaOrder
}

var counterMenu = [][]teaOrder{
	{{Recipe: "milk", Price: 60, Steps: []string{"leaves", "milk", "pull"}},
		{Recipe: "black", Price: 60, Steps: []string{"leaves", "sugar", "strain"}},
		{Recipe: "ginger", Price: 60, Steps: []string{"crush", "leaves", "milk", "pull"}}},
	{{Recipe: "dosa", Price: 80, Steps: []string{"batter", "spread", "ghee", "fold"}},
		{Recipe: "masala", Price: 80, Steps: []string{"batter", "spread", "masala", "fold"}}},
	{{Recipe: "porotta", Price: 90, Steps: []string{"stretch", "coil", "flip", "fluff"}}},
}

func (s *teaShift) nextOrder(now time.Time) {
	s.Order = s.tickets[s.Served]
	s.Order.ReadyAt = now.Add(400 * time.Millisecond).UnixMilli()
}

func (c *client) startTeaShift(site lifeLocation, now time.Time) string {
	s := c.life
	if s.Tea != nil || s.Mission != nil || s.Ticket != nil || s.Fishing != nil || s.Police || s.Wanted || c.riding != "" {
		return "Finish your active job before working at the tea counter."
	}
	if !c.atLifeSite(site, "chai") || c.Model != "walk" {
		return "Walk to the chai kada counter to start serving."
	}
	if now.Sub(s.lastTea) < 10*time.Second {
		return "The next tea shift opens in a few seconds."
	}
	names := []string{"Maya", "Binu", "Anjali", "Nithin", "Fathima", "Jithu", "Amal", "Sona"}
	guests := rand.Perm(len(names))
	shift := &teaShift{Site: site.ID, Total: len(counterMenu), Reward: 70}
	for i, group := range rand.Perm(len(counterMenu)) {
		options := counterMenu[group]
		ticket := options[rand.IntN(len(options))]
		ticket.Customer = names[guests[i]]
		ticket.Tip = 15
		if rand.IntN(4) == 0 {
			ticket.Tip = 25
		}
		shift.tickets[i] = ticket
		shift.Reward += ticket.Price
	}
	shift.nextOrder(now)
	s.Tea = shift
	return "Counter open. Plate each order while it’s hot for a tip."
}

func (c *client) workCounter(action, target string, now time.Time) string {
	s := c.life
	if s.Tea == nil {
		return "Start a tea shift first."
	}
	if c.Model != "walk" || !c.atLifeSite(lifeSites[s.Tea.Site], "chai") {
		return "Return to the chai counter on foot."
	}
	// Copy before changing progress so failed wallet writes can be rolled back.
	next := *s.Tea
	o := &next.Order
	if now.UnixMilli() < o.ReadyAt {
		return "Give it a moment."
	}
	if o.Step < len(o.Steps) {
		if action != "tea-step" || target != o.Steps[o.Step] {
			o.ReadyAt = now.Add(time.Second).UnixMilli()
			s.Tea = &next
			return "Check the ticket and try that step again."
		}
		o.Step++
		delay := 900 * time.Millisecond
		switch target {
		case "leaves", "milk", "spread", "coil", "flip":
			delay = 3 * time.Second
		case "ghee", "masala", "sugar":
			delay = 2 * time.Second
		}
		o.ReadyAt = now.Add(delay).UnixMilli()
		if o.Step == len(o.Steps) {
			o.TipUntil = o.ReadyAt + 2500
		}
		s.Tea = &next
		return ""
	}
	if action != "tea-serve" || target != o.Recipe {
		return "Serve the dish on the ticket."
	}
	sale := o.Price
	if now.UnixMilli() <= o.TipUntil {
		sale += o.Tip
	}
	s.Balance += sale
	next.Earned += sale
	next.Served++
	if next.Served == next.Total {
		s.Balance += 70
		s.Tea = nil
		s.lastTea = now
		return fmt.Sprintf("Counter closed · ₹%d sales and tips + ₹70 shift bonus", next.Earned)
	}
	note := fmt.Sprintf("%s · ₹%d paid", o.Customer, sale)
	if sale > o.Price {
		note += fmt.Sprintf(" including ₹%d tip", o.Tip)
	}
	next.nextOrder(now)
	s.Tea = &next
	return note
}
