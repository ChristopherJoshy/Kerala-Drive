package main

import (
	"fmt"
	"math"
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
