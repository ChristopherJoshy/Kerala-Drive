package main

import (
	"fmt"
	"math"
	"math/rand/v2"
	"slices"
	"time"
)

func (r *lifeBusRoute) corridor(x, z, progress float64) bool {
	// Shifting this window with reported distance avoids a full path scan
	// at 20 Hz, while leaving room for reasonable deviations and detours.
	distance := min(progress, r.measure[len(r.measure)-1])
	start, _ := slices.BinarySearch(r.measure, max(0, distance-280))
	end, _ := slices.BinarySearch(r.measure, distance+340)
	for i := max(1, start); i < min(end+1, len(r.Path)); i++ {
		a, b := r.Path[i-1], r.Path[i]
		dx, dz := b[0]-a[0], b[1]-a[1]
		length := dx*dx + dz*dz
		if length == 0 {
			continue
		}
		t := min(1, max(0, ((x-a[0])*dx+(z-a[1])*dz)/length))
		if math.Hypot(x-a[0]-t*dx, z-a[1]-t*dz) <= 125 {
			return true
		}
	}
	return false
}

func (c *client) finishBusStop(now time.Time) string {
	s, job := c.life, c.life.Mission
	route := lifeRoutes[routeID{job.From, job.Destination, job.Operator}]
	stop := lifeSites[job.To]
	minimum := route.measure[len(route.measure)-1]
	if job.Stop < job.Stops {
		minimum *= .50
	}
	if s.progress < max(35, minimum*.73-stop.Radius-45) {
		return "Drive the assigned route before checking in at this stop."
	}
	if job.Stop < job.Stops {
		if job.BoardUntil == 0 {
			next := *job
			next.BoardUntil = now.Add(4 * time.Second).UnixMilli()
			s.Mission = &next
			return "Doors open. Wait for passengers to board."
		}
		if now.UnixMilli() < job.BoardUntil {
			return "Passengers are still boarding."
		}
		next := *job
		next.Stop++
		next.To = route.waypoints[next.Stop-1]
		next.Passengers += 3 + route.Fare%4
		next.BoardUntil = 0
		start := slices.Index(route.Path, [2]float64{stop.X, stop.Z})
		next.Path = route.Path[max(0, start):]
		s.Mission = &next
		return fmt.Sprintf("%d passengers aboard. Next stop · %s.", next.Passengers, lifeSites[next.To].Name)
	}
	s.Balance += job.Reward
	s.Mission = nil
	s.lastMission = now
	return fmt.Sprintf("Route complete · %d passengers delivered · ₹%d earned.", job.Passengers, job.Reward)
}

type teaOrder struct {
	Recipe  string `json:"recipe"`
	ReadyAt int64  `json:"readyAt"`
}
type teaShift struct {
	Site   string   `json:"site"`
	Served int      `json:"served"`
	Total  int      `json:"total"`
	Reward int      `json:"reward"`
	Order  teaOrder `json:"order"`
}

func nextTeaOrder(now time.Time, previous string) teaOrder {
	recipes := []string{"milk", "black", "ginger"}
	i := rand.IntN(len(recipes))
	if recipes[i] == previous {
		i = (i + 1) % len(recipes)
	}
	return teaOrder{recipes[i], now.Add(time.Duration(2400+rand.IntN(1200)) * time.Millisecond).UnixMilli()}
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
	s.Tea = &teaShift{Site: site.ID, Total: 3, Reward: 300, Order: nextTeaOrder(now, "")}
	return "Tea shift started. Let each order brew, then serve the requested tea."
}

func (c *client) serveTea(recipe string, now time.Time) string {
	s := c.life
	shift := s.Tea
	if shift == nil {
		return "Start a tea shift first."
	}
	if c.Model != "walk" || !c.atLifeSite(lifeSites[shift.Site], "chai") {
		return "Return to the chai counter on foot to serve the order."
	}
	if now.UnixMilli() < shift.Order.ReadyAt {
		return "The order is still brewing."
	}
	if recipe != shift.Order.Recipe {
		next := *shift
		next.Order.ReadyAt = now.Add(1800 * time.Millisecond).UnixMilli()
		s.Tea = &next
		return "That was the wrong tea. The customer is waiting for a fresh cup."
	}
	next := *shift
	next.Served++
	if next.Served == next.Total {
		s.Balance += shift.Reward
		s.Tea = nil
		s.lastTea = now
		return fmt.Sprintf("Tea shift complete · %d orders served · ₹%d earned.", next.Total, shift.Reward)
	}
	next.Order = nextTeaOrder(now, shift.Order.Recipe)
	s.Tea = &next
	return fmt.Sprintf("Order served · %d of %d.", next.Served, next.Total)
}
