// Convert the two Google Open Buildings v3 S2 tiles covering Kerala into
// independently readable, compressed 1,024 metre cells. Run from repo root.
package main

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strconv"
)

const folder = "backend/data/enriched/"

type grid struct{ X, Z int }
type cells map[grid][]byte

type edge struct{ x, z, X, Z float64 }
type outline map[int][]edge

func edges(state [][]float64) outline {
	lines := outline{}
	for _, ring := range state {
		for i, j := 0, len(ring)-2; i < len(ring); j, i = i, i+2 {
			a, b := ring[j+1], ring[i+1]
			for k := int(math.Floor(math.Min(a, b) / 64)); k <= int(math.Floor(math.Max(a, b)/64)); k++ {
				lines[k] = append(lines[k], edge{ring[j], a, ring[i], b})
			}
		}
	}
	return lines
}

func (lines outline) contains(x, z float64) bool {
	inside := false
	for _, e := range lines[int(math.Floor(z/64))] {
		if (e.z > z) != (e.Z > z) && x < e.x+(z-e.z)*(e.X-e.x)/(e.Z-e.z) {
			inside = !inside
		}
	}
	return inside
}

func value(field []byte) float64 {
	n, err := strconv.ParseFloat(string(field), 64)
	if err != nil || math.IsNaN(n) || math.IsInf(n, 0) {
		log.Fatal("invalid coordinate or confidence")
	}
	return n
}

func metres(lat, lon float64) (float64, float64) {
	return (lon - 76) * 111330 * math.Cos(lat*math.Pi/180), (10 - lat) * 110610
}

func (c cells) ingest(r io.Reader, index map[grid]bool, state outline) (int, error) {
	scan := bufio.NewScanner(r)
	scan.Buffer(make([]byte, 64*1024), 4<<20)
	if !scan.Scan() || !bytes.HasPrefix(scan.Bytes(), []byte("latitude,longitude,area_in_meters,confidence,geometry,")) {
		return 0, fmt.Errorf("unexpected building header")
	}
	count := 0
	for scan.Scan() {
		line := scan.Bytes()
		var a, b, w, p []byte
		a, line, _ = bytes.Cut(line, []byte(","))
		lat := value(a)
		if lat < 8.15 || lat > 12.81 {
			continue
		}
		b, line, _ = bytes.Cut(line, []byte(","))
		lon := value(b)
		if lon < 74.84 || lon > 77.46 {
			continue
		}
		w, line, _ = bytes.Cut(line, []byte(","))
		p, line, _ = bytes.Cut(line, []byte(","))
		// Ignore low confidence detections, tiny sheds and merged city blocks.
		if value(p) < .75 || value(w) < 20 || value(w) > 7500 {
			continue
		}
		x, z := metres(lat, lon)
		key := grid{int(math.Floor(x / 1024)), int(math.Floor(z / 1024))}
		if !index[key] || !state.contains(x, z) {
			continue
		}
		ring, _, ok := bytes.Cut(line, []byte("))"))
		if !ok || !bytes.HasPrefix(ring, []byte(`"POLYGON((`)) || bytes.Contains(ring, []byte(")")) {
			continue
		}
		pairs := bytes.Split(ring[len(`"POLYGON((`):], []byte(","))
		if len(pairs) < 4 || len(pairs) > 37 {
			continue
		}
		buf := c[key]
		if len(buf) > 0 {
			buf = append(buf, ',')
		}
		buf = append(buf, `["b",0,[`...)
		for i, pair := range pairs[:len(pairs)-1] {
			if i > 0 {
				buf = append(buf, ',')
			}
			u, v, ok := bytes.Cut(bytes.TrimSpace(pair), []byte(" "))
			if !ok {
				return 0, fmt.Errorf("invalid polygon")
			}
			X, Z := metres(value(v), value(u))
			buf = strconv.AppendFloat(buf, X, 'f', 1, 64)
			buf = append(buf, ',')
			buf = strconv.AppendFloat(buf, Z, 'f', 1, 64)
		}
		c[key] = append(buf, ']', ']')
		count++
	}
	return count, scan.Err()
}

func check(err error) {
	if err != nil {
		log.Fatal(err)
	}
}
func main() {
	boundary, err := os.Open("frontend/public/kerala.gz")
	check(err)
	rawMap, err := gzip.NewReader(boundary)
	check(err)
	var overview struct{ State [][]float64 }
	check(json.NewDecoder(rawMap).Decode(&overview))
	check(rawMap.Close())
	check(boundary.Close())
	state := edges(overview.State)
	data, err := os.ReadFile(folder + "world.json")
	check(err)
	var keys map[string][2]int64
	check(json.Unmarshal(data, &keys))
	valid := make(map[grid]bool)
	for key := range keys {
		var g grid
		_, err := fmt.Sscanf(key, "%d_%d", &g.X, &g.Z)
		check(err)
		valid[g] = true
	}
	c := cells{}
	for _, id := range []string{"3b1", "3bb"} {
		paths, err := filepath.Glob("backend/data/google/" + id + ".[0-9]*")
		check(err)
		var parts []io.Reader
		var files []*os.File
		var offset int64
		for _, path := range paths {
			if filepath.Base(path) != fmt.Sprintf("%s.%010d", id, offset) {
				log.Fatal("missing range in ", id)
			}
			f, err := os.Open(path)
			check(err)
			stat, err := f.Stat()
			check(err)
			offset += stat.Size()
			parts = append(parts, f)
			files = append(files, f)
		}
		r, err := gzip.NewReader(io.MultiReader(parts...))
		check(err)
		n, err := c.ingest(r, valid, state)
		check(err)
		check(r.Close())
		for _, f := range files {
			check(f.Close())
		}
		log.Printf("%s: %d candidates", id, n)
	}
	if len(c) == 0 {
		log.Fatal("No valid buildings to export")
	}
	var order []grid
	for k := range c {
		order = append(order, k)
	}
	sort.Slice(order, func(i, j int) bool { a, b := order[i], order[j]; return a.X < b.X || a.X == b.X && a.Z < b.Z })
	out, err := os.Create(folder + "infill.tmp")
	check(err)
	index := map[string][2]int64{}
	var offset int64
	var buf bytes.Buffer
	gz, err := gzip.NewWriterLevel(&buf, gzip.BestSpeed)
	check(err)
	for _, key := range order {
		buf.Reset()
		gz.Reset(&buf)
		for _, part := range [][]byte{{'['}, c[key], {']'}} {
			_, err = gz.Write(part)
			check(err)
		}
		check(gz.Close())
		n, err := out.Write(buf.Bytes())
		check(err)
		index[fmt.Sprintf("%d_%d", key.X, key.Z)] = [2]int64{offset, int64(n)}
		offset += int64(n)
	}
	check(out.Close())
	raw, err := json.Marshal(index)
	check(err)
	check(os.WriteFile(folder+"infill.json.tmp", raw, 0644))
	check(os.Rename(folder+"infill.tmp", folder+"infill.pack"))
	check(os.Rename(folder+"infill.json.tmp", folder+"infill.json"))
	log.Printf("%d cells, %d bytes", len(index), offset)
}
