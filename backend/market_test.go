package main

import (
	"path/filepath"
	"slices"
	"testing"
	"time"
)

func TestOnlyOneBuyerAndNoSaleAfterDisconnect(t *testing.T) {
	store, err := openProgressJournal(filepath.Join(t.TempDir(), "trade.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.file.Close()
	w, now := makeWorld(), time.Now()
	w.progress = store
	a, b, c := lifeDriver(t, w, now), lifeDriver(t, w, now), lifeDriver(t, w, now)
	site := lifeSites["kollam-dealer"]
	position := func() {
		for _, driver := range []*client{a, b, c} {
			positionLife(driver, site, driver.life.Vehicle, now)
		}
	}
	position()
	a.life.Market.Stock[2] = 1
	list := message{Action: "offer", Target: b.ID, Price: 50, State: State{Model: "coir"}}
	w.marketCommand(a, list, now)
	if b.life.Offer == nil {
		t.Fatal("no first offer")
	}
	first := b.life.Offer.ID
	now = now.Add(6 * time.Second)
	position()
	list.Target = c.ID
	w.marketCommand(a, list, now)
	if c.life.Offer != nil {
		t.Fatal("second buyer got reserved stock")
	}
	w.marketCommand(b, message{Action: "decline", Target: first}, now)
	w.marketCommand(a, list, now)
	if c.life.Offer == nil {
		t.Fatal("stock still reserved after decline")
	}
	w.marketCommand(b, message{Action: "accept", Target: first}, now)
	w.leave(a, now, false)
	w.marketCommand(c, message{Action: "accept", Target: c.life.Offer.ID}, now)
	if a.life.Market.Stock[2] != 1 || b.life.Market.Stock[2] != 0 || c.life.Market.Stock[2] != 0 || a.life.Balance != lifeStartingBalance || b.life.Balance != lifeStartingBalance || c.life.Balance != lifeStartingBalance {
		t.Fatal("stale or disconnected sale mutated balances or stock")
	}
}

func TestMarketAtomicSaveReplay(t *testing.T) {
	path := filepath.Join(t.TempDir(), "trade.jsonl")
	store, err := openProgressJournal(path)
	if err != nil {
		t.Fatal(err)
	}
	w, now := makeWorld(), time.Now()
	w.progress = store
	a, b := lifeDriver(t, w, now), lifeDriver(t, w, now)
	site := lifeSites["kollam-dealer"]
	issue := func(c *client, m message) {
		now = now.Add(time.Second)
		positionLife(a, site, a.life.Vehicle, now)
		positionLife(b, site, b.life.Vehicle, now)
		w.lifeCommand(c, m, now)
		for len(c.out) > 0 {
			<-c.out
		}
	}
	cmd := func(c *client, action, item, target string, price int) message {
		return message{Action: action, Site: site.ID, State: State{Model: item}, Price: price, Target: target, Revision: c.life.Market.Revision}
	}
	buy := cmd(a, "purchase", "coir", "", 0)
	issue(a, buy)
	issue(a, buy)
	if a.life.Balance != lifeStartingBalance-95 || a.life.Market.Stock[2] != 1 {
		t.Fatal("purchase retry spent twice")
	}
	offer := cmd(a, "offer", "coir", b.ID, 85)
	issue(a, offer)
	if b.life.Offer == nil {
		t.Fatal("no offer")
	}
	accept := cmd(b, "accept", "", b.life.Offer.ID, 0)
	issue(b, accept)
	issue(b, accept)
	if a.life.Balance != lifeStartingBalance-10 || a.life.Market.Stock[2] != 0 || b.life.Market.Stock[2] != 1 || b.life.Balance != lifeStartingBalance-85 {
		t.Fatal("duplicated or lost stock")
	}
	issue(a, cmd(a, "buy", "pepper", "", 0))
	if a.life.Vehicle != "pepper" {
		t.Fatal("purchase failed")
	}
	hit := cmd(a, "dent", "pepper", "", 0)
	hit.Damage = [4]uint8{141, 18}
	issue(a, hit)
	issue(a, cmd(a, "equip", "sundown", "", 0))
	issue(a, cmd(a, "offer", "sundown", b.ID, 1))
	if b.life.Offer != nil {
		t.Fatal("starter listed")
	}
	issue(a, cmd(a, "offer", "pepper", b.ID, 1100))
	if b.life.Offer == nil || !b.life.Offer.Damaged {
		t.Fatal("missing vehicle condition")
	}
	accept = cmd(b, "accept", "", b.life.Offer.ID, 0)
	store.broken = true
	issue(b, accept)
	if !slices.Contains(a.life.Owned, "pepper") || slices.Contains(b.life.Owned, "pepper") || a.life.Market.Dents["pepper"] != hit.Damage || b.life.Offer == nil {
		t.Fatal("failed save mutated inventory")
	}
	store.broken = false
	issue(b, accept)
	issue(b, accept)
	if slices.Contains(a.life.Owned, "pepper") || !slices.Contains(b.life.Owned, "pepper") || b.life.Market.Dents["pepper"] != hit.Damage || b.life.Balance != lifeStartingBalance-1185 {
		t.Fatal("trade failed")
	}
	issue(b, cmd(b, "equip", "pepper", "", 0))
	repair := cmd(b, "repair", "pepper", "", 0)
	issue(b, repair)
	issue(b, repair)
	if b.life.Market.Dents["pepper"] != [4]uint8{} || b.life.Balance != lifeStartingBalance-1305 {
		t.Fatal("repair failed")
	}
	store.file.Close()
	loaded, err := openProgressJournal(path)
	if err != nil {
		t.Fatal(err)
	}
	defer loaded.file.Close()
	if loaded.accounts[b.profileToken].Market.Stock[2] != 1 || loaded.accounts[b.profileToken].Vehicle != "pepper" || len(loaded.accounts[b.profileToken].Market.Dents) > 0 || slices.Contains(loaded.accounts[a.profileToken].Owned, "pepper") {
		t.Fatal("trade replay failed")
	}
}
