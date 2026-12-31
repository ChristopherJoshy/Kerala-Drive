package main

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"math"
	"math/rand/v2"
	"slices"
	"strings"
	"time"
)

// Sites are drawn from the local OpenStreetMap extract. Fictional businesses,
// assignments and bus schedules use those places as points of reference.
//
//go:embed life_world.json
var lifeWorldJSON []byte

const (
	lifeStartingBalance = 3500
	arrestRange         = 8
	wantedDisplayRange  = 100
)

type lifePoint struct {
	X float64 `json:"x"`
	Z float64 `json:"z"`
}

type lifeLocation struct {
	lifePoint
	ID        string  `json:"id"`
	Kind      string  `json:"kind"`
	Name      string  `json:"name"`
	Place     string  `json:"place"`
	District  string  `json:"district"`
	Lat       float64 `json:"lat"`
	Lon       float64 `json:"lon"`
	Radius    float64 `json:"radius"`
	Fictional bool    `json:"fictional,omitempty"`
}

type lifeRoute struct {
	From     string `json:"from"`
	To       string `json:"to"`
	Fare     int    `json:"fare"`
	Seconds  int    `json:"seconds"`
	Operator string `json:"operator"`
	Reward   int    `json:"reward"`
	Stops    int    `json:"stops"`
}

type lifeBusRoute struct {
	lifeRoute
	Path      [][2]float64 `json:"path"`
	waypoints []string
	measure   []float64
}

type lifeCar struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Price int    `json:"price"`
}

type lifeDirectory struct {
	Locations []lifeLocation `json:"locations"`
	Routes    []lifeRoute    `json:"routes"`
	Catalog   []lifeCar      `json:"catalog"`
}

type routeID struct{ from, to, operator string }

var lifeMap, lifeSites, lifeRoutes, lifeMissionPaths, lifeCars = loadLifeWorld()

func loadLifeWorld() (lifeDirectory, map[string]lifeLocation, map[routeID]*lifeBusRoute, map[[2]string][][2]float64, map[string]lifeCar) {
	var data struct {
		Locations    []lifeLocation `json:"locations"`
		Routes       []lifeBusRoute `json:"routes"`
		MissionPaths []lifeBusRoute `json:"missionPaths"`
		Catalog      []lifeCar      `json:"catalog"`
	}
	if err := json.Unmarshal(lifeWorldJSON, &data); err != nil {
		panic(err)
	}
	places := make(map[string]lifeLocation, len(data.Locations))
	for _, place := range data.Locations {
		places[place.ID] = place
	}
	routes := make(map[routeID]*lifeBusRoute, len(data.Routes)*2)
	brief := make([]lifeRoute, 0, len(data.Routes)*2)
	for i := range data.Routes {
		route := &data.Routes[i]
		route.measure = make([]float64, len(route.Path))
		for j := 1; j < len(route.Path); j++ {
			a, b := route.Path[j-1], route.Path[j]
			route.measure[j] = route.measure[j-1] + math.Hypot(b[0]-a[0], b[1]-a[1])
		}
		route.Operator = "ksrtc"
		route.Reward = 480 + route.Fare*10
		route.waypoints = []string{route.To}
		route.Stops = 1
		routes[routeID{route.From, route.To, route.Operator}] = route
		brief = append(brief, route.lifeRoute)
		local := *route
		local.Operator = "private"
		local.Fare = max(10, route.Fare-3)
		local.Reward = 390 + local.Fare*10
		local.Seconds += max(4, route.Seconds/7)
		if len(route.Path) > 8 && route.measure[len(route.measure)-1] > 650 {
			at, _ := slices.BinarySearch(route.measure, route.measure[len(route.measure)-1]*.53)
			at = min(len(route.Path)-2, max(1, at))
			p := route.Path[at]
			id := "private-stop-" + route.From + "-" + route.To
			from := places[route.From]
			places[id] = lifeLocation{ID: id, Kind: "dropoff", lifePoint: lifePoint{p[0], p[1]}, Name: "Local pickup", Place: from.Place, District: from.District, Radius: 48, Fictional: true}
			local.waypoints = []string{id, route.To}
			local.Reward += 150
			local.Stops = 2
		}
		routes[routeID{local.From, local.To, local.Operator}] = &local
		brief = append(brief, local.lifeRoute)
	}
	cars := make(map[string]lifeCar, len(data.Catalog))
	for _, car := range data.Catalog {
		cars[car.ID] = car
	}
	paths := make(map[[2]string][][2]float64, len(data.MissionPaths))
	for _, route := range data.MissionPaths {
		paths[[2]string{route.From, route.To}] = route.Path
	}
	return lifeDirectory{data.Locations, brief, data.Catalog}, places, routes, paths, cars
}

type lifeMission struct {
	Kind        string       `json:"kind"`
	From        string       `json:"from"`
	To          string       `json:"to"`
	Reward      int          `json:"reward"`
	Path        [][2]float64 `json:"path,omitempty"`
	Operator    string       `json:"operator,omitempty"`
	Service     string       `json:"service,omitempty"`
	Destination string       `json:"destination,omitempty"`
	Stop        int          `json:"stop,omitempty"`
	Stops       int          `json:"stops,omitempty"`
	Passengers  int          `json:"passengers,omitempty"`
	BoardUntil  int64        `json:"boardUntil,omitempty"`
}

type lifeTicket struct {
	From         string       `json:"from"`
	To           string       `json:"to"`
	Fare         int          `json:"fare"`
	DepartedAt   int64        `json:"departedAt"`
	ArrivesAt    int64        `json:"arrivesAt"`
	Path         [][2]float64 `json:"path"`
	Operator     string       `json:"operator"`
	HoldAt       int64        `json:"holdAt,omitempty"`
	ResumeAt     int64        `json:"resumeAt,omitempty"`
	HoldProgress float64      `json:"holdProgress,omitempty"`
}

type lifeFishing struct {
	Site   string `json:"site"`
	BiteAt int64  `json:"biteAt"`
	EndsAt int64  `json:"endsAt"`
}

type lifePlayer struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type lifeProfile struct {
	Market       marketAccount `json:"market"`
	Offer        *tradeOffer   `json:"offer,omitempty"`
	Balance      int           `json:"balance"`
	Owned        []string      `json:"owned"`
	Vehicle      string        `json:"vehicle"`
	Police       bool          `json:"police"`
	Wanted       bool          `json:"wanted"`
	Pursuit      *pursuitBrief `json:"pursuit,omitempty"`
	Pursuits     bool          `json:"pursuits"`
	Mission      *lifeMission  `json:"mission,omitempty"`
	Ticket       *lifeTicket   `json:"ticket,omitempty"`
	Fishing      *lifeFishing  `json:"fishing,omitempty"`
	Tea          *teaShift     `json:"tea,omitempty"`
	WantedNearby []lifePlayer  `json:"wantedNearby,omitempty"`
}

type lifeRide struct {
	ID   string `json:"id"`
	Fare int    `json:"fare"`
}

type lifeEvent struct {
	Arrested bool        `json:"arrested,omitempty"`
	Type     string      `json:"type"`
	Profile  lifeProfile `json:"profile"`
	Message  string      `json:"message,omitempty"`
	Spawn    *lifePoint  `json:"spawn,omitempty"`
	Ride     *lifeRide   `json:"ride,omitempty"`
}

type lifeState struct {
	lifeProfile
	records
	sale                *tradeOffer
	lastOffer, lastDent time.Time
	enforcementWanted   bool
	speedingSince       time.Time
	lastDriving         time.Time
	incident            pursuitContact
	policeCar           policeSample
	backup              [2]policeSample
	escapeSince         time.Time
	dispatchWindow      time.Time
	wantedUntil         time.Time
	wantedAfter         time.Time
	lastAction          time.Time
	lastIncident        time.Time
	lastRoster          time.Time
	lastMission         time.Time
	lastTea             time.Time
	poseUnstable        time.Time
	spawn               *lifePoint
	ride                *lifeRide
	boardUntil          time.Time
	progress            float64
	pending             *lifeEvent
}

func newLife() *lifeState {
	return &lifeState{lifeProfile: lifeProfile{
		Balance:  lifeStartingBalance,
		Owned:    []string{"sundown"},
		Vehicle:  "sundown",
		Pursuits: true,
	}}
}

func (c *client) welcome() map[string]any {
	msg := map[string]any{"type": "welcome", "id": c.ID, "token": c.token, "muted": c.muted, "health": c.health(time.Now())}
	if c.profileTaken {
		msg["lifeError"] = "Your game progress is open in another tab. Close that tab and reload to restore it."
	}
	if c.life != nil {
		msg["lifeWorld"] = clientLifeDirectory
		msg["profile"] = c.life.lifeProfile
		if c.profileToken != "" {
			msg["profileToken"] = c.profileToken
		}
		// A rejoined job resumes at its last server-observed position. Use
		// the existing spawn guard on the first movement after reconnect.
		if c.life.spawn == nil && !c.ready && (c.life.Mission != nil || c.life.Tea != nil) {
			c.life.spawn = &lifePoint{X: c.X, Z: c.Z}
		}
		if c.life.spawn != nil {
			msg["spawn"] = c.life.spawn
		} else if c.resume != nil && c.life.Ticket == nil {
			msg["resume"] = c.resume
		}
	}
	return msg
}

var clientLifeDirectory = func() lifeDirectory {
	directory := lifeMap
	directory.Locations = slices.Clone(lifeMap.Locations)
	for id, place := range lifeSites {
		if strings.HasPrefix(id, "private-stop-") {
			place.Lat = 10 - place.Z/110610
			place.Lon = 76 + place.X/(111330*math.Cos(place.Lat*math.Pi/180))
			directory.Locations = append(directory.Locations, place)
		}
	}
	slices.SortFunc(directory.Locations, func(a, b lifeLocation) int { return strings.Compare(a.ID, b.ID) })
	return directory
}()

func (c *client) lifeFlush() {
	if c.life == nil || c.life.pending == nil {
		return
	}
	c.life.pending.Profile = c.life.lifeProfile
	if c.life.pending.Ride != c.life.ride {
		c.life.pending.Ride = nil
	}
	if send(c, c.life.pending) {
		c.life.pending = nil
	}
}

func (c *client) lifeReport(message string, ride *lifeRide) {
	c.reportEvent(message, ride, false)
}
func (c *client) reportEvent(message string, ride *lifeRide, arrested bool) {
	if pending := c.life.pending; pending != nil {
		arrested = arrested || pending.Arrested
		if message == "" {
			message = pending.Message
		}
		if ride == nil {
			ride = pending.Ride
		}
	}
	c.life.pending = &lifeEvent{
		Type: "life", Arrested: arrested, Profile: c.life.lifeProfile, Message: message, Spawn: c.life.spawn, Ride: ride,
	}
	c.lifeFlush()
}

func (c *client) atLifeSite(site lifeLocation, kind string) bool {
	return site.ID != "" && (kind == "" || site.Kind == kind) && math.Abs(c.Speed) <= 3 &&
		math.Hypot(c.X-site.X, c.Z-site.Z) <= site.Radius
}

func (c *client) lifePoseFresh(now time.Time) bool {
	return c.active && c.ready && c.conn != nil && now.Sub(c.moved) <= 1500*time.Millisecond
}

func (c *client) sendLifeTo(location lifeLocation) {
	c.reserveLiftRefund()
	c.life.spawn = &location.lifePoint
	c.life.Fishing, c.life.Mission = nil, nil
	c.life.Tea = nil
	c.life.ride, c.life.Ticket = nil, nil
	c.riding = ""
	c.ready = false
}

func (c *client) lifeMoved(p *State, now time.Time) bool {
	s := c.life
	if s == nil {
		_, ownedModel := lifeCars[p.Model]
		return !ownedModel
	}
	if pending := s.spawn; pending != nil {
		if math.Hypot(p.X-pending.X, p.Z-pending.Z) > 110 {
			return false
		}
		s.spawn = nil
	}
	if pass := s.Ticket; pass != nil {
		p.X, p.Z, p.A, p.Speed = pass.motion(now)
		p.Model = "bus"
		return true
	}
	if _, ownedModel := lifeCars[p.Model]; ownedModel && p.Model != s.Vehicle {
		return false
	}
	if c.ready {
		distance := math.Hypot(p.X-c.X, p.Z-c.Z)
		seconds := now.Sub(c.moved).Seconds()
		warped := distance > 25+110*min(seconds, 2)
		if warped {
			s.poseUnstable = now.Add(3 * time.Second)
			if s.Mission != nil {
				s.Mission = nil
				c.lifeReport("Trip ended after fast travel.", nil)
			}
		} else if job := s.Mission; job != nil {
			if job.Kind != "bus" {
				s.progress += distance
			} else if p.Model == "bus" && c.riding == "" {
				route := lifeRoutes[routeID{job.From, job.Destination, job.Operator}]
				if route.corridor(p.X, p.Z, s.progress) {
					s.progress += distance
				}
			}
			if job.BoardUntil > 0 && (p.Model != "bus" || math.Abs(p.Speed) > 3 || math.Hypot(p.X-lifeSites[job.To].X, p.Z-lifeSites[job.To].Z) > lifeSites[job.To].Radius) {
				next := *job
				next.BoardUntil = 0
				s.Mission = &next
				c.lifeReport("Boarding interrupted. Stop again at the pickup.", nil)
			}
		}
	}
	return true
}

func (r *lifeBusRoute) motion(fraction float64) (x, z, a, speed float64) {
	length := r.measure[len(r.measure)-1]
	distance := min(1, max(0, fraction)) * length
	j, _ := slices.BinarySearch(r.measure, distance)
	j = max(1, min(j, len(r.measure)-1))
	left, right := r.Path[j-1], r.Path[j]
	step := r.measure[j] - r.measure[j-1]
	t := (distance - r.measure[j-1]) / step
	dx, dz := right[0]-left[0], right[1]-left[1]
	speed = length / float64(r.Seconds)
	if fraction >= 1 {
		speed = 0
	}
	return left[0] + t*dx, left[1] + t*dz, math.Atan2(dx, -dz), speed
}

func (ticket *lifeTicket) motion(now time.Time) (x, z, a, speed float64) {
	route := lifeRoutes[routeID{ticket.From, ticket.To, ticket.Operator}]
	stamp := now.UnixMilli()
	duration := ticket.ArrivesAt - ticket.DepartedAt
	progress := stamp - ticket.DepartedAt
	holding := ticket.ResumeAt > ticket.HoldAt && stamp >= ticket.HoldAt && stamp < ticket.ResumeAt
	if ticket.ResumeAt > ticket.HoldAt {
		duration -= ticket.ResumeAt - ticket.HoldAt
		progress -= min(max(0, stamp-ticket.HoldAt), ticket.ResumeAt-ticket.HoldAt)
	}
	fraction := float64(progress) / float64(duration)
	if holding {
		fraction = ticket.HoldProgress
	}
	x, z, a, speed = route.motion(fraction)
	if holding || stamp < ticket.DepartedAt || stamp >= ticket.ArrivesAt {
		return x, z, a, 0
	}
	speed = route.measure[len(route.measure)-1] * 1000 / float64(duration)
	return
}

func (w *world) lifeFrame(c *client, now time.Time, peers []*client) {
	if c.life == nil {
		return
	}
	s := c.life
	w.updatePursuit(c, now)
	if s.Fishing != nil && now.UnixMilli() > s.Fishing.EndsAt+1500 {
		s.Fishing = nil
		c.lifeReport("The fish got away. Cast again when you’re ready.", nil)
	}
	if s.Police && now.Sub(s.lastRoster) >= 350*time.Millisecond {
		s.lastRoster = now
		var wanted []lifePlayer
		for _, p := range peers {
			if p.life != nil && p.life.Wanted && now.Before(p.life.wantedUntil) && p.lifePoseFresh(now) && voiceDistanceSq(c, p) <= wantedDisplayRange*wantedDisplayRange {
				wanted = append(wanted, lifePlayer{p.ID, p.Name})
			}
		}
		slices.SortFunc(wanted, func(a, b lifePlayer) int { return strings.Compare(a.ID, b.ID) })
		if !slices.Equal(wanted, s.WantedNearby) && send(c, struct {
			Type string       `json:"type"`
			List []lifePlayer `json:"list"`
		}{"life-wanted", wanted}) {
			s.WantedNearby = wanted
		}
	}
}

func (w *world) lifeCommand(c *client, m message, now time.Time) {
	s := c.life
	if m.Action == "police-sample" {
		w.samplePolice(c, m, now)
		return
	}
	if s == nil {
		return
	}
	// Automatic collision reports must not consume the player's action slot.
	if m.Action == "dent" {
		if c.lifePoseFresh(now) {
			w.marketCommand(c, m, now)
		}
		return
	}
	if m.Action == "hit-run" || m.Action == "npc-arrest" {
		if now.Sub(s.lastIncident) < 150*time.Millisecond {
			return
		}
		s.lastIncident = now
	} else {
		if now.Sub(s.lastAction) < 150*time.Millisecond {
			c.lifeReport("One action at a time. Try again.", nil)
			return
		}
		s.lastAction = now
	}
	leavingBus := m.Action == "ticket-arrive" || s.Ticket != nil && (m.Action == "alight" || m.Action == "cancel")
	if !c.lifePoseFresh(now) && !leavingBus {
		c.lifeReport("Wait until your position is synced.", nil)
		return
	}
	site := lifeSites[m.Site]
	if s.Ticket != nil && !leavingBus {
		c.lifeReport("Alight before starting another activity.", nil)
		return
	}
	var note string
	var ride *lifeRide
	var arrest lifeArrestResult
	if s.Tea != nil && m.Action != "tea-step" && m.Action != "tea-serve" && m.Action != "cancel" && m.Action != "pursuits" {
		c.lifeReport("Finish your tea shift or clock out first.", nil)
		return
	}
	changes := []lifeChange{{c, *s}}
	switch m.Action {
	case "repair", "purchase", "sell", "offer", "accept", "decline":
		w.marketCommand(c, m, now)
		return
	case "pursuits":
		note = c.togglePursuits()
	case "hit-run":
		w.notePursuitContact(c, m.Target, now)
		return
	case "npc-arrest":
		w.arrestByPoliceNPC(c, now)
		return
	case "police":
		note = c.lifePolice(site)
	case "wanted":
		note = c.lifeWanted(now)
	case "arrest":
		for _, suspect := range w.members {
			if suspect.ID == m.Target && suspect != c && suspect.life != nil {
				changes = append(changes, lifeChange{suspect, *suspect.life})
				arrest = lifeArrest(c, suspect, now)
				break
			}
		}
		note = arrest.message
		if note == "" {
			note = "That player has no active wanted notice."
		}
	case "pizza", "chai", "bus":
		note = c.startLifeMission(m.Action, site, m.Target, m.Operator, now)
	case "tea-start":
		note = c.startTeaShift(site, now)
	case "tea-step", "tea-serve":
		note = c.workCounter(m.Action, m.Target, now)
	case "complete":
		note = c.finishLifeMission(now)
	case "cancel":
		if s.Ticket != nil {
			note = c.lifeLeaveBus(now, false)
		} else {
			s.Mission, s.Fishing, s.Tea = nil, nil, nil
			note = "Activity ended."
		}
	case "fish-cast", "fish-reel":
		note = c.lifeFish(m.Action, site, now)
	case "buy", "equip":
		note = c.lifeVehicle(m.Action, m.Model, site)
	case "ticket":
		note = c.lifeBuyTicket(site, m.Target, m.Operator, now)
	case "ticket-arrive":
		note = c.lifeLeaveBus(now, true)
	case "alight":
		note = c.lifeLeaveBus(now, false)
	case "hail":
		ride, note = w.lifeBoard(c, m.Target, now)
	default:
		return
	}
	if !w.saveLife(changes...) {
		c.lifeReport("Game progress could not be saved. Please retry this action.", nil)
		return
	}
	if arrest.target != nil {
		arrest.target.sendLifeTo(arrest.station)
		arrest.target.reportEvent(fmt.Sprintf("Arrested · −₹%d", arrest.fine), nil, true)
	}
	c.lifeReport(note, ride)
}

func (c *client) lifePolice(site lifeLocation) string {
	s := c.life
	if s.Police {
		s.Police = false
		s.WantedNearby = nil
		return "Police shift ended."
	}
	if s.Wanted || s.Mission != nil {
		return "Finish your current activity before starting a police shift."
	}
	if !c.atLifeSite(site, "police") {
		return "Stop at a police station to start your shift."
	}
	s.Police = true
	return "Police shift started. Nearby wanted players will appear on your duty roster."
}

func (c *client) lifeWanted(now time.Time) string {
	s := c.life
	if s.Wanted {
		return "A wanted notice is already active."
	}
	if s.Police || s.Mission != nil || now.Before(s.wantedAfter) {
		return "Pursuits are unavailable during this shift, delivery or cooldown."
	}
	s.startPursuit(now, 5*time.Minute, false)
	return "Pursuit started. Break contact with the search units or hold out until dispatch calls them off."
}

type lifeArrestResult struct {
	target  *client
	station lifeLocation
	fine    int
	message string
}

func lifeArrest(officer, suspect *client, now time.Time) lifeArrestResult {
	if !officer.life.Police || officer.Model != "walk" || math.Abs(officer.Speed) > 2 {
		return lifeArrestResult{message: "Approach the stopped suspect on foot while on duty."}
	}
	if now.Before(officer.life.poseUnstable) {
		return lifeArrestResult{message: "Wait a moment after arriving before making an arrest."}
	}
	s := suspect.life
	if !suspect.lifePoseFresh(now) || !s.Wanted || !now.Before(s.wantedUntil) {
		return lifeArrestResult{message: "That player has no active wanted notice."}
	}
	if math.Abs(suspect.Speed) > 2 || now.Before(s.poseUnstable) || voiceDistanceSq(officer, suspect) > arrestRange*arrestRange {
		return lifeArrestResult{message: "The suspect must be stopped within 8 m."}
	}
	station := nearestPoliceStation(suspect)
	fine := min(s.Balance, 300)
	s.Balance -= fine
	s.Caught++
	officer.life.Arrests++
	s.finishPursuit(now, 5*time.Minute)
	officer.life.Balance += fine
	return lifeArrestResult{suspect, station, fine, fmt.Sprintf("Arrest recorded. You received ₹%d.", fine)}
}

func busOperator(operator string) string {
	if operator == "" {
		return "ksrtc"
	}
	return operator
}

func (c *client) startLifeMission(kind string, site lifeLocation, target, operator string, now time.Time) string {
	s := c.life
	if s.Mission != nil || s.Wanted || s.Police || s.Fishing != nil || s.Tea != nil || c.riding != "" {
		return "Finish your current activity before starting a job."
	}
	if now.Sub(s.lastMission) < 6*time.Second {
		return "The next job opens in a few seconds."
	}
	if !c.atLifeSite(site, kind) {
		return "Stop at the pickup marker to start this job."
	}
	reward, to := 0, ""
	switch kind {
	case "pizza":
		to, reward = strings.TrimSuffix(site.ID, "-pizza")+"-dropoff", 420
	case "chai":
		to, reward = strings.TrimSuffix(site.ID, "-chai")+"-dropoff", 280
	case "bus":
		operator = busOperator(operator)
		if target == "" {
			for _, route := range lifeMap.Routes {
				if route.From == site.ID && route.Operator == operator {
					target = route.To
					break
				}
			}
		}
		route := lifeRoutes[routeID{site.ID, target, operator}]
		if route == nil {
			return "This route does not leave from this stop."
		}
		c.reserveLiftRefund()
		end := len(route.Path)
		if route.Stops > 1 {
			stop := lifeSites[route.waypoints[0]]
			end = slices.Index(route.Path, [2]float64{stop.X, stop.Z}) + 1
		}
		s.Mission = &lifeMission{Kind: kind, From: site.ID, To: route.waypoints[0], Reward: route.Reward, Path: route.Path[:end],
			Operator: operator, Destination: route.To, Service: site.ID + "-" + operator + "-" + route.To,
			Stop: 1, Stops: route.Stops, Passengers: 4 + route.Fare%5}
		s.progress = 0
		return "Bus assigned. Next stop · " + lifeSites[s.Mission.To].Name
	}
	drop := lifeSites[to]
	if drop.ID == "" {
		return "There is no destination for this pickup yet."
	}
	path := lifeMissionPaths[[2]string{site.ID, to}]
	s.Mission = &lifeMission{Kind: kind, From: site.ID, To: to, Reward: reward, Path: path}
	s.progress = 0
	return "Job started. Next stop · " + drop.Name
}

func (c *client) finishLifeMission(now time.Time) string {
	s := c.life
	job := s.Mission
	if job == nil {
		return "There’s no active delivery or bus run."
	}
	origin, drop := lifeSites[job.From], lifeSites[job.To]
	if !c.atLifeSite(drop, "") {
		return "Stop at the marked destination to finish the trip."
	}
	if job.Kind == "bus" && (c.Model != "bus" || c.riding != "") {
		return "Bring your assigned bus to the destination."
	}
	if job.Kind == "bus" {
		return c.finishBusStop(now)
	}
	length := math.Hypot(origin.X-drop.X, origin.Z-drop.Z)
	if s.progress < max(60, length-origin.Radius-drop.Radius) {
		return "Drive from the pickup point before completing the trip."
	}
	s.Balance += job.Reward
	s.Mission = nil
	s.lastMission = now
	return fmt.Sprintf("Trip complete · ₹%d earned.", job.Reward)
}

func (c *client) lifeFish(action string, site lifeLocation, now time.Time) string {
	s := c.life
	if s.Mission != nil || s.Wanted || s.Police || c.Model != "walk" {
		return "Leave your vehicle at a fishing spot and finish any active shift first."
	}
	stamp := now.UnixMilli()
	if action == "fish-cast" {
		if !c.atLifeSite(site, "fishing") {
			return "Walk to the marked fishing spot to cast."
		}
		if s.Fishing != nil && stamp <= s.Fishing.EndsAt {
			return "Your line is already in the water."
		}
		bite := stamp + int64(2300+rand.IntN(2700))
		s.Fishing = &lifeFishing{site.ID, bite, bite + 1150}
		return "Line cast. Reel in when the float dips."
	}
	cast := s.Fishing
	if cast == nil {
		return "Cast a line first."
	}
	s.Fishing = nil
	if !c.atLifeSite(lifeSites[cast.Site], "fishing") {
		return "You left the fishing spot."
	}
	if stamp < cast.BiteAt {
		return "You pulled too soon. Cast again."
	}
	if stamp > cast.EndsAt {
		return "The fish escaped. Cast again."
	}
	reward := 95 + int((cast.EndsAt-stamp)/12)
	s.Balance += reward
	return fmt.Sprintf("Catch landed · ₹%d earned.", reward)
}

func (c *client) lifeVehicle(action, model string, site lifeLocation) string {
	s := c.life
	if s.Mission != nil || s.Fishing != nil || s.Wanted || c.riding != "" || math.Abs(c.Speed) > 3 {
		return "Stop and finish your current activity before changing vehicles."
	}
	car, exists := lifeCars[model]
	if !exists {
		return "That vehicle isn’t in the catalogue."
	}
	if action == "equip" {
		if !slices.Contains(s.Owned, model) {
			return "Buy this vehicle before taking it out."
		}
		s.Vehicle = model
		return car.Name + " is ready to drive."
	}
	if !c.atLifeSite(site, "dealer") {
		return "Stop at a dealership to buy a vehicle."
	}
	if slices.Contains(s.Owned, model) {
		return "You already own the " + car.Name + "."
	}
	if s.Balance < car.Price {
		return "You need more game credits for this vehicle."
	}
	s.Balance -= car.Price
	s.Owned = append(s.Owned, model)
	s.Vehicle = model
	return fmt.Sprintf("%s purchased · ₹%d.", car.Name, car.Price)
}

func (c *client) lifeBuyTicket(site lifeLocation, to, operator string, now time.Time) string {
	s := c.life
	operator = busOperator(operator)
	route := lifeRoutes[routeID{site.ID, to, operator}]
	if route == nil || !c.atLifeSite(site, "bus") {
		return "Stop at the departure stand and choose a scheduled bus."
	}
	if s.Mission != nil || s.Fishing != nil || s.Tea != nil || s.Wanted || s.Police || c.riding != "" {
		return "Finish your current activity before boarding."
	}
	if s.Balance < route.Fare {
		return "You do not have enough game credits for this fare."
	}
	c.reserveLiftRefund()
	s.Balance -= route.Fare
	s.Ticket = &lifeTicket{
		From: site.ID, To: to, Fare: route.Fare, DepartedAt: now.UnixMilli(),
		ArrivesAt: now.Add(time.Duration(route.Seconds) * time.Second).UnixMilli(), Path: route.Path, Operator: operator,
	}
	if route.Stops > 1 {
		stop := lifeSites[route.waypoints[0]]
		i := slices.Index(route.Path, [2]float64{stop.X, stop.Z})
		if i > 0 {
			const dwell int64 = 4000
			ticket := s.Ticket
			ticket.HoldProgress = route.measure[i] / route.measure[len(route.measure)-1]
			ticket.HoldAt = now.UnixMilli() + int64(float64(route.Seconds*1000)*ticket.HoldProgress)
			ticket.ResumeAt = ticket.HoldAt + dwell
			ticket.ArrivesAt += dwell
		}
	}
	return fmt.Sprintf("Ticket paid · ₹%d · Boarding for %s.", route.Fare, lifeSites[to].Name)
}

func (c *client) lifeLeaveBus(now time.Time, requireArrival bool) string {
	ticket := c.life.Ticket
	if ticket == nil {
		return "You have no active bus ticket."
	}
	if now.UnixMilli() < ticket.ArrivesAt {
		if requireArrival {
			return "Your bus is still running to the next stop."
		}
		x, z, _, _ := ticket.motion(now)
		c.sendLifeTo(lifeLocation{lifePoint: lifePoint{x, z}})
		return "You got off the bus along the route."
	}
	destination := lifeSites[ticket.To]
	c.sendLifeTo(destination)
	return "Arrived at " + destination.Name + "."
}

func (w *world) lifeBoard(c *client, id string, now time.Time) (*lifeRide, string) {
	s := c.life
	car := w.fleet[id]
	if s.Mission != nil || s.Fishing != nil || s.Wanted || c.Model != "walk" || c.riding != "" ||
		car == nil || now.Sub(car.updated) > 2*time.Second || car.rangeSq(c) > 32*32 || math.Abs(c.Y-car.Y) > 3 || car.Speed > 2.5 {
		return nil, "Wait next to a stopped vehicle on foot to board."
	}
	if s.ride != nil && !s.boardUntil.IsZero() {
		if s.ride.ID == car.ID && now.Before(s.boardUntil) {
			return s.ride, "Your lift is ready to board."
		}
		c.reserveLiftRefund()
	}
	fare := 0
	switch car.Kind {
	case "ksrtc", "bus":
		fare = 15
	case "auto":
		fare = 25
	case "taxi":
		fare = 40
	}
	if s.Balance < fare {
		return nil, "You do not have enough game credits for the fare."
	}
	s.Balance -= fare
	s.ride = &lifeRide{car.ID, fare}
	s.boardUntil = now.Add(7 * time.Second)
	w.trafficAction(c, message{Type: "board", Ride: car.ID}, now)
	return s.ride, fmt.Sprintf("Lift confirmed · ₹%d.", fare)
}

func (c *client) lifeAllowsRide(id string, now time.Time) bool {
	return c.life == nil || c.life.ride != nil && c.life.ride.ID == id && (c.riding == id || now.Before(c.life.boardUntil))
}

func (c *client) reserveLiftRefund() {
	if c.life.ride == nil || c.life.boardUntil.IsZero() {
		return
	}
	c.life.Balance += c.life.ride.Fare
	c.life.ride = nil
	c.life.boardUntil = time.Time{}
}

func (c *client) expiringLift(now time.Time) bool {
	return c.life != nil && c.life.ride != nil && !c.life.boardUntil.IsZero() && !now.Before(c.life.boardUntil)
}
