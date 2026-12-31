package main

import (
	"bufio"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"slices"
	"time"
)

type lifeProgress struct {
	records
	Return  *lifePoint    `json:"return,omitempty"`
	Market  marketAccount `json:"market"`
	Balance int           `json:"balance"`
	Owned   []string      `json:"owned"`
	Vehicle string        `json:"vehicle"`
	Metres  float64       `json:"metres,omitempty"`
	Name    string        `json:"name,omitempty"`
}

func (s lifeState) progressProfile() lifeProgress {
	balance := s.Balance
	if s.ride != nil && !s.boardUntil.IsZero() {
		balance += s.ride.Fare
	}
	return lifeProgress{Balance: balance, Owned: s.Owned, Vehicle: s.Vehicle, Market: s.Market, records: s.records}
}

type progressJournal struct {
	file                              *os.File
	offset                            int64
	accounts                          map[string]lifeProgress
	ranks, caught, arrests, roadKills *rankNode
	pending                           map[string]lifeProgress
	nextFlush                         time.Time
	broken                            bool
}

func validProfileToken(value string) bool {
	if len(value) != base64.RawURLEncoding.EncodedLen(20) {
		return false
	}
	decoded, err := base64.RawURLEncoding.Strict().DecodeString(value)
	return err == nil && len(decoded) == 20
}

func openProgressJournal(path string) (*progressJournal, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return nil, err
	}
	file, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err := lockProgressFile(file); err != nil {
		file.Close()
		return nil, fmt.Errorf("could not lock the progress journal for writing: %w", err)
	}
	store := &progressJournal{file: file, accounts: make(map[string]lifeProgress), pending: make(map[string]lifeProgress)}
	if err := store.replay(); err != nil {
		file.Close()
		return nil, err
	}
	for token, profile := range store.accounts {
		store.updateRank(token, lifeProgress{}, profile)
	}
	return store, nil
}

func (s *progressJournal) replay() error {
	reader := bufio.NewReader(s.file)
	for {
		line, err := reader.ReadBytes('\n')
		if errors.Is(err, io.EOF) {
			if len(line) > 0 {
				// A crash can leave a final partial write. Earlier complete
				// records are the authoritative state.
				if err := s.file.Truncate(s.offset); err != nil {
					return err
				}
				return s.file.Sync()
			}
			return nil
		}
		if err != nil {
			return err
		}
		var entry map[string]lifeProgress
		if err := json.Unmarshal(line, &entry); err != nil || len(entry) == 0 {
			return fmt.Errorf("invalid progress record at byte %d", s.offset)
		}
		for token, value := range entry {
			if p := value.Return; p != nil && (p.X < -160000 || p.X > 180000 || p.Z < -345000 || p.Z > 230000) {
				return fmt.Errorf("invalid return point at byte %d", s.offset)
			}
			if !validProfileToken(token) || value.Balance < 0 || value.Metres < 0 || value.Metres > 1<<53 || !value.records.valid() ||
				(value.Metres > 0 || value.records != (records{})) && !validName(value.Name) || !slices.Contains(value.Owned, value.Vehicle) ||
				!slices.Contains(value.Owned, "sundown") || len(value.Owned) > len(lifeCars) || !value.Market.valid(value.Owned) {
				return fmt.Errorf("invalid progress data at byte %d", s.offset)
			}
			seen := make(map[string]bool, len(value.Owned))
			for _, model := range value.Owned {
				if _, exists := lifeCars[model]; !exists || seen[model] {
					return fmt.Errorf("invalid owned vehicle at byte %d", s.offset)
				}
				seen[model] = true
			}
			s.accounts[token] = value
		}
		s.offset += int64(len(line))
	}
}

func (s *progressJournal) save(entry map[string]lifeProgress) error {
	if len(entry) == 0 {
		return nil
	}
	if s.broken {
		return errors.New("progress journal needs attention")
	}
	line, err := json.Marshal(entry)
	if err != nil {
		return err
	}
	line = append(line, '\n')
	_, err = s.file.WriteAt(line, s.offset)
	if err == nil {
		err = s.file.Sync()
	}
	if err != nil {
		if truncateErr := s.file.Truncate(s.offset); truncateErr != nil {
			s.broken = true
		} else if syncErr := s.file.Sync(); syncErr != nil {
			s.broken = true
		}
		return err
	}
	s.offset += int64(len(line))
	for token, value := range entry {
		value.Owned = slices.Clone(value.Owned)
		s.updateRank(token, s.accounts[token], value)
		s.accounts[token] = value
		delete(s.pending, token)
	}
	return nil
}

type lifeChange struct {
	player *client
	before lifeState
}

func (w *world) saveLife(changes ...lifeChange) bool {
	if w.progress == nil {
		return true
	}
	var updates map[string]lifeProgress
	for _, change := range changes {
		c := change.player
		if c == nil || c.profileToken == "" {
			continue
		}
		before, after := change.before.progressProfile(), c.life.progressProfile()
		if before.records == after.records && before.Market.Revision == after.Market.Revision && before.Balance == after.Balance && before.Vehicle == after.Vehicle && slices.Equal(before.Owned, after.Owned) {
			continue
		}
		if updates == nil {
			updates = make(map[string]lifeProgress)
		}
		current := w.progress.accounts[c.profileToken]
		after.Metres, after.Name, after.Return = current.Metres, c.Name, current.Return
		updates[c.profileToken] = after
	}
	if err := w.progress.save(updates); err != nil {
		log.Printf("saving game progress: %v", err)
		for _, change := range changes {
			if change.player != nil {
				*change.player.life = change.before
			}
		}
		return false
	}
	return true
}

func (w *world) openLifeProfile(c *client, token string) {
	c.life = newLife()
	if w.progress == nil {
		return
	}
	if !validProfileToken(token) {
		token = key()
	}
	c.profileToken = token
	if saved, exists := w.progress.accounts[token]; exists {
		c.resume = saved.Return
		c.life.Balance = saved.Balance
		c.life.Owned = slices.Clone(saved.Owned)
		c.life.Vehicle = saved.Vehicle
		c.life.Market = saved.Market
		c.life.records = saved.records
	}
}
