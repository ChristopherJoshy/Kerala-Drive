package main

import (
	"encoding/json"
	"math"
	"slices"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func lifeDriver(t *testing.T, w *world, now time.Time) *client {
	t.Helper()
	c := w.join(new(websocket.Conn), "", "Test Player", now, true, "")
	var welcome struct {
		Profile lifeProfile   `json:"profile"`
		World   lifeDirectory `json:"lifeWorld"`
	}
	if err := json.Unmarshal(<-c.out, &welcome); err != nil || len(welcome.World.Locations) == 0 ||
		welcome.Profile.Balance != lifeStartingBalance || !slices.Contains(welcome.Profile.Owned, "sundown") {
		t.Fatalf("welcome missing wallet, starter or map directory: %v", err)
	}
	return c
}

func positionLife(c *client, site lifeLocation, model string, now time.Time) {
	c.ready, c.moved = true, now
	c.State = State{X: site.X, Z: site.Z, Model: model}
}

func runLife(w *world, c *client, now time.Time, action, site, target, model string) {
	if c.ready {
		c.moved = now
	}
	w.lifeCommand(c, message{Action: action, Site: site, Target: target, State: State{Model: model}}, now)
	for len(c.out) > 0 {
		<-c.out
	}
}

func TestLifeDirectory(t *testing.T) {
	if len(lifeSites) != len(clientLifeDirectory.Locations) || len(lifeCars) != 26 {
		t.Fatal("duplicate sites or missing vehicles")
	}
	districts := make(map[string]map[string]bool)
	for _, site := range lifeMap.Locations {
		if site.Place == "" || site.Radius <= 0 || site.Lat < 8 || site.Lat > 13 || site.Lon < 74 || site.Lon > 78 {
			t.Fatalf("invalid site: %#v", site)
		}
		if districts[site.District] == nil {
			districts[site.District] = make(map[string]bool)
		}
		districts[site.District][site.Kind] = true
	}
	if len(districts) != 14 {
		t.Fatalf("got %d districts", len(districts))
	}
	for district, kinds := range districts {
		for _, kind := range []string{"police", "pizza", "chai", "dealer", "bus", "dropoff"} {
			if !kinds[kind] {
				t.Errorf("%s missing %s", district, kind)
			}
		}
	}
	routesByDistrict := make(map[string]bool)
	for pair, route := range lifeRoutes {
		from, to := lifeSites[pair.from], lifeSites[pair.to]
		x, z, _, _ := route.motion(0)
		if math.Hypot(from.X-x, from.Z-z) > .01 {
			t.Errorf("route origin differs from %s", from.ID)
		}
		x, z, _, speed := route.motion(1)
		if math.Hypot(to.X-x, to.Z-z) > .01 || speed != 0 || route.Seconds <= 0 || route.Fare <= 0 {
			t.Errorf("invalid route destination %s", to.ID)
		}
		if from.Kind != "bus" || to.Kind != "bus" || lifeRoutes[routeID{pair.to, pair.from, pair.operator}] == nil {
			t.Errorf("route %v does not have usable stops in both directions", pair)
		}
		routesByDistrict[from.District] = true
	}
	if len(routesByDistrict) != len(districts) {
		t.Fatal("scheduled rides do not cover all fourteen districts")
	}
	for _, site := range lifeMap.Locations {
		if site.Kind != "pizza" && site.Kind != "chai" {
			continue
		}
		drop := lifeSites[site.ID[:len(site.ID)-len(site.Kind)]+"dropoff"]
		path := lifeMissionPaths[[2]string{site.ID, drop.ID}]
		if len(path) < 2 || path[0] != [2]float64{site.X, site.Z} || path[len(path)-1] != [2]float64{drop.X, drop.Z} {
			t.Errorf("missing mapped delivery path for %s", site.ID)
		}
	}
}

func TestNewGarageUnlocksKeepWireIndices(t *testing.T) {
	models := []string{"thumba", "ponmudi", "periyar", "anila", "kadal", "nilgiri"}
	w, now := makeWorld(), time.Now()
	player := lifeDriver(t, w, now)
	dealer := lifeSites["ernakulam-dealer"]
	positionLife(player, dealer, "sundown", now)
	for i, model := range models {
		car, exists := lifeCars[model]
		if !exists || car.Name == "" || car.Price <= 0 || modelIndex(model) != 20+i {
			t.Fatalf("bad catalog or network model for %q: %#v", model, car)
		}
		player.life.Balance = car.Price
		runLife(w, player, now.Add(time.Duration(i+1)*time.Second), "buy", dealer.ID, "", model)
		if player.life.Vehicle != model || player.life.Balance != 0 || !slices.Contains(player.life.Owned, model) {
			t.Fatalf("purchase of %q did not update the profile: %#v", model, player.life.lifeProfile)
		}
	}
}

func TestLifeDealershipAndReconnect(t *testing.T) {
	w, now := makeWorld(), time.Now()
	player := lifeDriver(t, w, now)
	dealer := lifeSites["ernakulam-dealer"]
	positionLife(player, dealer, "sundown", now)
	runLife(w, player, now, "buy", "kannur-dealer", "", "pepper")
	if len(player.life.Owned) != 1 {
		t.Fatal("remote purchase accepted")
	}
	runLife(w, player, now.Add(time.Second), "buy", dealer.ID, "", "firefly")
	if player.life.Balance != lifeStartingBalance {
		t.Fatal("unaffordable purchase accepted")
	}
	runLife(w, player, now.Add(2*time.Second), "buy", dealer.ID, "", "pepper")
	runLife(w, player, now.Add(3*time.Second), "buy", dealer.ID, "", "pepper")
	price := lifeCars["pepper"].Price
	if player.life.Balance != lifeStartingBalance-price || player.life.Vehicle != "pepper" || len(player.life.Owned) != 2 {
		t.Fatalf("purchase was not applied exactly once: %#v", player.life.lifeProfile)
	}
	runLife(w, player, now.Add(4*time.Second), "equip", "", "", "firefly")
	if player.life.Vehicle != "pepper" {
		t.Fatal("unowned vehicle equipped")
	}
	w.leave(player, now.Add(5*time.Second), false)
	back := w.join(new(websocket.Conn), player.token, player.Name, now.Add(6*time.Second), true, "")
	if back != player || back.life.Balance != lifeStartingBalance-price {
		t.Fatal("reattaching lost the wallet")
	}
}

func TestLifeDeliveriesRequireTheTrip(t *testing.T) {
	w, now := makeWorld(), time.Now()
	player := lifeDriver(t, w, now)
	pickup, drop := lifeSites["mattupetty-pizza"], lifeSites["mattupetty-dropoff"]
	positionLife(player, pickup, "sundown", now)
	runLife(w, player, now, "pizza", pickup.ID, "", "")
	job := player.life.Mission
	if job == nil || job.To != drop.ID {
		t.Fatal("missing pizza route")
	}
	runLife(w, player, now.Add(time.Second), "complete", "", "", "")
	if player.life.Balance != lifeStartingBalance || player.life.Mission == nil {
		t.Fatal("delivery completed away from destination")
	}
	jump := State{X: drop.X, Z: drop.Z, Model: "sundown"}
	player.lifeMoved(&jump, now.Add(1050*time.Millisecond))
	if player.life.Mission != nil || player.life.Balance != lifeStartingBalance {
		t.Fatal("fast travel did not cancel delivery")
	}

	now = now.Add(2 * time.Second)
	pickup = lifeSites["mattupetty-chai"]
	positionLife(player, pickup, "sundown", now)
	runLife(w, player, now, "chai", pickup.ID, "", "")
	job = player.life.Mission
	for i := 1; i <= 100; i++ {
		t := float64(i) / 100
		p := State{X: pickup.X + (drop.X-pickup.X)*t, Z: pickup.Z + (drop.Z-pickup.Z)*t, Model: "sundown"}
		now = now.Add(time.Second)
		player.lifeMoved(&p, now)
		player.State, player.moved = p, now
	}
	runLife(w, player, now, "complete", "", "", "")
	runLife(w, player, now.Add(time.Second), "complete", "", "", "")
	if player.life.Balance != lifeStartingBalance+job.Reward || player.life.Mission != nil {
		t.Fatalf("delivery must pay exactly once: %#v", player.life.lifeProfile)
	}
}

func TestLifeTicketChargesAndUsesTheRoad(t *testing.T) {
	w, now := makeWorld(), time.Now()
	player := lifeDriver(t, w, now)
	origin, goal := lifeSites["mattupetty-stop"], lifeSites["munnar-terminal"]
	positionLife(player, origin, "walk", now)
	runLife(w, player, now, "ticket", origin.ID, "kozhikode-terminal", "")
	if player.life.Ticket != nil {
		t.Fatal("invalid route sold")
	}
	now = now.Add(time.Second)
	runLife(w, player, now, "ticket", origin.ID, goal.ID, "")
	ticket := player.life.Ticket
	if ticket == nil || len(ticket.Path) < 2 || player.life.Balance != lifeStartingBalance-ticket.Fare {
		t.Fatal("ticket or fare missing")
	}
	runLife(w, player, now.Add(time.Second), "ticket-arrive", "", "", "")
	if player.life.Ticket == nil || player.life.spawn != nil {
		t.Fatal("allowed early arrival")
	}
	state := player.State
	player.lifeMoved(&state, time.UnixMilli((ticket.DepartedAt+ticket.ArrivesAt)/2))
	if state.Model != "bus" || state.Speed <= 0 || math.Hypot(state.X-origin.X, state.Z-origin.Z) < 100 {
		t.Fatal("scheduled bus failed to move along its route")
	}
	runLife(w, player, time.UnixMilli(ticket.ArrivesAt), "ticket-arrive", "", "", "")
	if player.life.Ticket != nil || player.life.spawn == nil || *player.life.spawn != goal.lifePoint || player.ready {
		t.Fatal("ticket failed to deliver player to confirmed stop")
	}
	if player.lifeMoved(&State{X: origin.X, Z: origin.Z, Model: "walk"}, time.UnixMilli(ticket.ArrivesAt)) {
		t.Fatal("pre-arrival packet accepted after transfer")
	}
}

func TestLifeTicketAlightUsesScheduledPosition(t *testing.T) {
	w, now := makeWorld(), time.Now()
	player := lifeDriver(t, w, now)
	origin, goal := lifeSites["mattupetty-stop"], lifeSites["munnar-terminal"]
	positionLife(player, origin, "walk", now)
	runLife(w, player, now, "ticket", origin.ID, goal.ID, "")
	ticket := player.life.Ticket
	midway := time.UnixMilli((ticket.DepartedAt + ticket.ArrivesAt) / 2)
	x, z, _, _ := ticket.motion(midway)
	runLife(w, player, midway, "alight", "", origin.ID, "")
	if player.life.Ticket != nil || player.life.spawn == nil ||
		math.Hypot(player.life.spawn.X-x, player.life.spawn.Z-z) > .01 ||
		player.life.Balance != lifeStartingBalance-ticket.Fare {
		t.Fatal("alighting did not preserve the fare and authoritative route position")
	}
}

func TestLifeArrestChecksRangeWantedAndFine(t *testing.T) {
	w, now := makeWorld(), time.Now()
	officer, suspect := lifeDriver(t, w, now), lifeDriver(t, w, now)
	station := lifeSites["alappuzha-police"]
	positionLife(officer, station, "walk", now)
	positionLife(suspect, station, "sundown", now)
	runLife(w, officer, now, "arrest", "", suspect.ID, "")
	runLife(w, officer, now.Add(time.Second), "police", station.ID, "", "")
	runLife(w, officer, now.Add(2*time.Second), "arrest", "", suspect.ID, "")
	if officer.life.Balance != lifeStartingBalance || !officer.life.Police || suspect.life.spawn != nil {
		t.Fatal("arrest approved without duty and live wanted notice")
	}
	runLife(w, suspect, now.Add(3*time.Second), "wanted", "", "", "")
	suspect.Y = 9
	now = now.Add(4 * time.Second)
	suspect.moved = now
	runLife(w, officer, now, "arrest", "", suspect.ID, "")
	if !suspect.life.Wanted || suspect.life.spawn != nil {
		t.Fatal("arrest crossed vertical separation")
	}
	now = now.Add(time.Second)
	suspect.Y, suspect.moved = 0, now
	runLife(w, officer, now, "arrest", "", suspect.ID, "")
	runLife(w, officer, now.Add(time.Second), "arrest", "", suspect.ID, "")
	if suspect.life.Wanted || suspect.life.spawn == nil || suspect.life.Balance != lifeStartingBalance-300 ||
		officer.life.Balance != lifeStartingBalance+300 {
		t.Fatal("arrest did not clear the notice and transfer the fine once")
	}
}

func TestLifeFishingAndLift(t *testing.T) {
	w, now := makeWorld(), time.Now()
	player := lifeDriver(t, w, now)
	fishing := lifeSites["mattupetty-fish"]
	positionLife(player, fishing, "walk", now)
	runLife(w, player, now, "fish-cast", fishing.ID, "", "")
	runLife(w, player, now.Add(time.Second), "fish-reel", "", "", "")
	if player.life.Fishing != nil || player.life.Balance != lifeStartingBalance {
		t.Fatal("early reel was paid")
	}
	runLife(w, player, now.Add(2*time.Second), "fish-cast", fishing.ID, "", "")
	if player.life.Fishing == nil {
		t.Fatal("failed to cast again")
	}
	bite := time.UnixMilli(player.life.Fishing.BiteAt)
	runLife(w, player, bite, "fish-reel", "", "", "")
	balance := player.life.Balance
	if balance <= lifeStartingBalance {
		t.Fatal("timed catch was not paid")
	}
	car := &trafficCar{trafficPose: trafficPose{ID: "deadbeef-01234567", Kind: "ksrtc", X: player.X, Z: player.Z}, updated: bite}
	w.fleet = map[string]*trafficCar{car.ID: car}
	runLife(w, player, bite.Add(time.Second), "hail", "", car.ID, "")
	runLife(w, player, bite.Add(2*time.Second), "hail", "", car.ID, "")
	if player.life.ride == nil || player.life.ride.Fare != 15 || player.life.Balance != balance-15 {
		t.Fatal("lift did not debit exactly once")
	}
}

func TestBusOperatorsHaveDifferentStopsAndPayOnce(t *testing.T) {
	w, now := makeWorld(), time.Now()
	driver := lifeDriver(t, w, now)
	from, to := lifeSites["ernakulam-terminal"], lifeSites["ernakulam-stop"]
	positionLife(driver, from, "sundown", now)
	send := func(action, service, target string, at time.Time) {
		driver.moved = at
		w.lifeCommand(driver, message{Action: action, Site: from.ID, Operator: service, Target: target}, at)
		for len(driver.out) > 0 {
			<-driver.out
		}
	}
	send("bus", "unknown", to.ID, now)
	if driver.life.Mission != nil {
		t.Fatal("unknown operator accepted")
	}
	now = now.Add(time.Second)
	send("bus", "ksrtc", to.ID, now)
	express := driver.life.Mission
	if express == nil || express.Operator != "ksrtc" || express.To != to.ID || express.Stops != 1 {
		t.Fatal("express misassigned")
	}
	now = now.Add(time.Second)
	send("cancel", "", "", now)
	now = now.Add(time.Second)
	send("bus", "private", to.ID, now)
	local := driver.life.Mission
	if local == nil || local.Operator != "private" || local.Destination != to.ID || local.Stops != 2 || local.To == to.ID {
		t.Fatal("private job did not include a pickup")
	}
	now = now.Add(time.Second)
	waypoint := lifeSites[local.To]
	positionLife(driver, waypoint, "bus", now)
	send("complete", "", "", now)
	if driver.life.Mission.BoardUntil != 0 {
		t.Fatal("allowed boarding without driving the route")
	}
	driver.life.progress = 3000
	now = now.Add(time.Second)
	send("complete", "", "", now)
	boarding := driver.life.Mission
	if boarding.BoardUntil <= now.UnixMilli() {
		t.Fatal("bus doors did not open")
	}
	send("complete", "", "", now.Add(time.Second))
	if driver.life.Mission.Stop != 1 {
		t.Fatal("departed before boarding finished")
	}
	now = time.UnixMilli(boarding.BoardUntil)
	send("complete", "", "", now)
	final := driver.life.Mission
	if final.Stop != 2 || final.To != to.ID || final.Service != local.Service || final.Passengers <= local.Passengers {
		t.Fatal("second leg lost the assigned service or passengers")
	}
	if final.Path[0] != [2]float64{waypoint.X, waypoint.Z} {
		t.Fatal("route guidance did not move to next leg")
	}
	now = now.Add(time.Second)
	positionLife(driver, to, "bus", now)
	driver.life.progress = 9000
	send("complete", "", "", now)
	send("complete", "", "", now.Add(time.Second))
	if driver.life.Mission != nil || driver.life.Balance != lifeStartingBalance+local.Reward {
		t.Fatal("route paid incorrectly")
	}
}

func TestTeaShopShiftRequiresThreeCorrectLocalOrders(t *testing.T) {
	w, now := makeWorld(), time.Now()
	player := lifeDriver(t, w, now)
	shop := lifeSites["mattupetty-chai"]
	positionLife(player, shop, "sundown", now)
	runLife(w, player, now, "tea-start", shop.ID, "", "")
	if player.life.Tea != nil {
		t.Fatal("started a tea shift from the car")
	}
	now = now.Add(time.Second)
	positionLife(player, shop, "walk", now)
	runLife(w, player, now, "tea-start", shop.ID, "", "")
	shift := player.life.Tea
	if shift == nil || shift.Reward != 300 {
		t.Fatal("tea shift missing or unbalanced")
	}
	next := func(late bool) time.Time {
		at := time.UnixMilli(player.life.Tea.Order.ReadyAt)
		if late {
			at = at.Add(3 * time.Second)
		}
		if now.Add(200 * time.Millisecond).After(at) {
			return now.Add(200 * time.Millisecond)
		}
		return at
	}
	order := shift.Order
	runLife(w, player, now.Add(200*time.Millisecond), "tea-step", "", order.Steps[0], "")
	if player.life.Tea.Order.Step != 0 {
		t.Fatal("early action counted")
	}
	now = next(false)
	runLife(w, player, now, "tea-serve", "", order.Recipe, "")
	if player.life.Tea.Served != 0 || player.life.Tea.Order.ReadyAt <= now.UnixMilli() {
		t.Fatal("skipped cooking")
	}
	now = next(false)
	positionLife(player, lifeSites["idukki-pizza"], "walk", now)
	runLife(w, player, now, "tea-step", "", order.Steps[0], "")
	if player.life.Tea.Order.Step != 0 {
		t.Fatal("cooked remotely")
	}
	now = now.Add(time.Second)
	positionLife(player, shop, "walk", now)
	var tips int
	kinds := map[string]bool{}
	for n := 0; n < 3; n++ {
		shift := player.life.Tea
		if shift == nil || shift.Served != n {
			t.Fatal("lost a customer")
		}
		order := shift.Order
		kinds[order.Recipe] = true
		for i, step := range order.Steps {
			now = next(false)
			runLife(w, player, now, "tea-step", "", step, "")
			if player.life.Tea.Order.Step != i+1 {
				t.Fatal("correct step rejected")
			}
			if n == 1 && i == 1 {
				w.leave(player, now, false)
				now = now.Add(2 * time.Second)
				back := w.join(new(websocket.Conn), player.token, player.Name, now, true, "")
				if back != player || back.life.Tea.Order.Step != i+1 || back.life.Tea.Order.Customer != order.Customer {
					t.Fatal("reconnect lost the order")
				}
				if !back.lifeMoved(&back.State, now) {
					t.Fatal("failed to resume at counter")
				}
				positionLife(back, shop, "walk", now)
			}
		}
		now = next(n == 0)
		if n > 0 {
			tips += order.Tip
		}
		if n == 2 {
			runLife(w, player, now, "tea-serve", "", "wrong", "")
			if player.life.Tea.Served != 2 {
				t.Fatal("served the wrong ticket")
			}
			now = now.Add(time.Second)
		}
		runLife(w, player, now, "tea-serve", "", order.Recipe, "")
		runLife(w, player, now.Add(200*time.Millisecond), "tea-serve", "", order.Recipe, "")
	}
	if !kinds["porotta"] || !(kinds["dosa"] || kinds["masala"]) || !(kinds["milk"] || kinds["ginger"] || kinds["black"]) {
		t.Fatal("shift lacked variety")
	}
	if player.life.Tea != nil || player.life.Balance != lifeStartingBalance+shift.Reward+tips {
		t.Fatal("sales, bonus or tips paid incorrectly")
	}
}

func TestPrivateTicketStopsForPickup(t *testing.T) {
	w, now := makeWorld(), time.Now()
	c := lifeDriver(t, w, now)
	from, to := lifeSites["ernakulam-terminal"], lifeSites["ernakulam-stop"]
	positionLife(c, from, "walk", now)
	w.lifeCommand(c, message{Action: "ticket", Site: from.ID, Target: to.ID, Operator: "private"}, now)
	pass := c.life.Ticket
	if pass == nil || pass.Operator != "private" || pass.ResumeAt-pass.HoldAt != 4000 {
		t.Fatal("private ticket missing pickup dwell")
	}
	x, z, _, speed := pass.motion(time.UnixMilli(pass.HoldAt + 2000))
	route := lifeRoutes[routeID{pass.From, pass.To, pass.Operator}]
	stop := lifeSites[route.waypoints[0]]
	if speed != 0 || math.Hypot(x-stop.X, z-stop.Z) > .02 {
		t.Fatal("private bus moved while boarding")
	}
	if _, _, _, speed = pass.motion(time.UnixMilli(pass.ResumeAt + 500)); speed <= 0 {
		t.Fatal("private bus did not depart pickup")
	}
}
