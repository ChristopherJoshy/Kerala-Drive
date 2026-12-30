package main

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestProgressRestoresPrivateWalletAfterRestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "profiles.jsonl")
	store, err := openProgressJournal(path)
	if err != nil {
		t.Fatal(err)
	}
	w, now := makeWorld(), time.Now()
	w.progress = store
	c := lifeDriver(t, w, now)
	if !validProfileToken(c.profileToken) || c.profileToken == c.token {
		t.Fatal("missing a separate private profile token")
	}
	dealer := lifeSites["kollam-dealer"]
	positionLife(c, dealer, "sundown", now)
	runLife(w, c, now, "buy", dealer.ID, "", "pepper")
	runLife(w, c, now.Add(time.Second), "equip", dealer.ID, "", "sundown")
	other := w.join(new(websocket.Conn), "", c.Name, now.Add(2*time.Second), true, "")
	if other.profileToken == c.profileToken || other.life.Balance != lifeStartingBalance {
		t.Fatal("a display name provided access to another wallet")
	}
	conflict := w.join(new(websocket.Conn), "", c.Name, now.Add(3*time.Second), true, c.profileToken)
	if conflict.life != nil || !conflict.profileTaken {
		t.Fatal("two active connections could spend from the same wallet")
	}
	if err := store.file.Close(); err != nil {
		t.Fatal(err)
	}

	store, err = openProgressJournal(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.file.Close()
	w = makeWorld()
	w.progress = store
	back := w.join(new(websocket.Conn), "", "Renamed", now.Add(time.Minute), true, c.profileToken)
	if back.profileToken != c.profileToken || back.life.Balance != lifeStartingBalance-lifeCars["pepper"].Price ||
		back.life.Vehicle != "sundown" || !slices.Contains(back.life.Owned, "pepper") {
		t.Fatalf("wallet or selection lost after restart: %#v", back.life.lifeProfile)
	}
}

func TestProgressIgnoresPartialJournalRecord(t *testing.T) {
	path := filepath.Join(t.TempDir(), "profiles.jsonl")
	store, err := openProgressJournal(path)
	if err != nil {
		t.Fatal(err)
	}
	token := key()
	if err := store.save(map[string]lifeProgress{token: {Balance: 1024, Owned: []string{"sundown"}, Vehicle: "sundown"}}); err != nil {
		t.Fatal(err)
	}
	if _, err := store.file.WriteAt([]byte("{\"incomplete"), store.offset); err != nil {
		t.Fatal(err)
	}
	before := store.offset
	if err := store.file.Close(); err != nil {
		t.Fatal(err)
	}
	recovered, err := openProgressJournal(path)
	if err != nil {
		t.Fatal(err)
	}
	defer recovered.file.Close()
	info, err := os.Stat(path)
	if err != nil || info.Size() != before || recovered.accounts[token].Balance != 1024 {
		t.Fatal("partial record damaged an earlier committed wallet")
	}
}

func TestProgressRejectsSecondWriter(t *testing.T) {
	path := filepath.Join(t.TempDir(), "profiles.jsonl")
	store, err := openProgressJournal(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.file.Close()
	if other, err := openProgressJournal(path); err == nil {
		other.file.Close()
		t.Fatal("another server could overwrite the open journal")
	}
}

func TestProgressSaveFailureKeepsWalletAndOwnership(t *testing.T) {
	path := filepath.Join(t.TempDir(), "profiles.jsonl")
	store, err := openProgressJournal(path)
	if err != nil {
		t.Fatal(err)
	}
	w, now := makeWorld(), time.Now()
	w.progress = store
	c := lifeDriver(t, w, now)
	if err := store.file.Close(); err != nil {
		t.Fatal(err)
	}
	dealer := lifeSites["kollam-dealer"]
	positionLife(c, dealer, "sundown", now)
	runLife(w, c, now, "buy", dealer.ID, "", "pepper")
	if c.life.Balance != lifeStartingBalance || c.life.Vehicle != "sundown" || len(c.life.Owned) != 1 {
		t.Fatal("failed progress write spent game credits")
	}
}
