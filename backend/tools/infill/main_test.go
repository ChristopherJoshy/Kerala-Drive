package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestInfill(t *testing.T) {
	area := edges([][]float64{{-2, -2, 1000, -2, 1000, 1000, -2, 1000}})
	c := cells{}
	const csv = `latitude,longitude,area_in_meters,confidence,geometry,full_plus_code
10,76,50,0.91,"POLYGON((76 10,76.0001 10,76 10.0001,76 10))",TEST
10,76,50,0.62,"POLYGON((76 10,76.0001 10,76 10.0001,76 10))",LOW
10,77,50,0.93,"POLYGON((77 10,77.0001 10,77 10.0001,77 10))",OUTSIDE
`
	count, err := c.ingest(strings.NewReader(csv), map[grid]bool{{0, 0}: true, {107, 0}: true}, area)
	if err != nil || count != 1 || len(c) != 1 {
		t.Fatal(count, err)
	}
	var out []json.RawMessage
	if err := json.Unmarshal(c[grid{}], &out); err != nil || len(out) != 3 || string(out[2]) != "[0.0,0.0,11.0,0.0,0.0,-11.1]" {
		t.Fatal(string(c[grid{}]), err)
	}
}
