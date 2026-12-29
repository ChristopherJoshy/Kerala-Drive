# Kerala Drive

This browser driving prototype uses Three.js, WebGPU or WebGL2, and a Go server. It streams real map data at 1:1 scale. The prepared base extract includes 2,604,226 mapped buildings and 667,386 road segments. Satellite detections supplement the building outlines. [Building and landscape sources](docs/architecture.md) explains coverage, estimates, photographed landmarks and how to refresh the offline data. Traffic and most facades are simulated.

## Run locally

Use the prepared world in this workspace. The server needs `backend/data/enriched/world.pack`, its `world.json` index, `backend/data/cover`, `backend/data/elevation.bin` and `backend/data/hospitals.json`.

```powershell
Set-Location frontend
npm ci
npm run build
Set-Location ../backend
go run . -world data/enriched -addr 127.0.0.1:8081
```

Open [the game](http://127.0.0.1:8081/) or [120 Hz mode](http://127.0.0.1:8081/?fps=120). Add `renderer=webgl` to the query string to test WebGL2. Rebuild the frontend and reload after edits. Restart Go for server changes.

Use WASD or arrows, Space for the handbrake, C for the camera, E to walk or enter, B for a lift, M for the map, F to recover, V to mute or unmute nearby voice and Esc for settings. Nearby voice uses an open microphone after driving starts and you grant access on localhost or HTTPS. You can also mute individual players.

Steering is manual. To find an exact location on the map, paste decimal coordinates such as `9.9676, 76.3202` or search for `Pala church` or `KSRTC Pala`. Names can also be searched in Malayalam. Fast travel uses a nearby public road.

In settings you can switch between petrol, turbo and electric powertrains, record up to three minutes of driving and play a local ghost. Saving another drive replaces the last one in this browser. Touch devices can opt into tilt steering.

## Hosting the web client

The Vercel project root is `frontend`. Its [vercel.json](frontend/vercel.json) installs the locked dependencies and builds the Vite client with cross-origin isolation. Use Node.js 24. The Go process, spatial packs, generated archives and local credentials stay outside Vercel.

The Vercel build command in `frontend/vercel.json` already sets `VITE_GAME_ORIGIN=https://13.233.150.90`. No Vercel environment variable setup is needed. If the VPS address changes, update the command and redeploy. Local `npm run build` still uses the current host by default.

On the game server set `KERALA_FRONTEND_ORIGIN` to the exact production HTTPS origin assigned by Vercel. The server permits its own host by default and rejects wildcards.

On the VPS, run `sudo systemctl edit kerala-drive` and add the following lines, replacing the example URL with the deployed frontend origin.

```ini
[Service]
Environment="KERALA_FRONTEND_ORIGIN=https://your-project.vercel.app"
```

Run `sudo systemctl restart kerala-drive` when the world is empty. This clears in-memory sessions. Check that the browser receives a WebSocket welcome from `/world` and can load `/elevation.bin`, `/hospitals.json`, `/cover/`, `/tiles/` and `/infill/`. The public data routes must permit cross-origin reads. An HTML fallback on these routes will break loading.

The VPS serves game data only. Its root path returns 404. Keep the optional baked map on the data server at `/baked/index.json` and `/baked/kerala-<id>.pak`. Enable byte ranges and expose the `Content-Range` response header to browser clients. Publish the index after verifying the archive. With no index the client generates geometry locally.

A fresh clone already contains the runtime vehicle assets. Raw vehicle archives, the full offline GIS inputs, the local elevation and spatial packs and baked geometry remain outside Git. For a local server, use the prepared workspace or rebuild the GIS inputs first. See [source coverage and build order](docs/architecture.md).

## Bake the map locally

Run these commands from `frontend` with the prepared map data available. Use `npm run textures` to rebuild the compressed KTX2 textures when the source maps change.

```powershell
npm run bake
npm run validate:bake
npm run build
```

The default bake covers district starts and selected routes including both ends of Nedumudy Bridge, Vyttila, Athirappilly Falls, photographed landmark areas including Thampanoor terminal, Ananthapuri Hospital, Mar Sleeva Medicity, St Thomas High School in Palai and St George’s Church in Aruvithura, plus the College of Engineering Trivandrum computer science block, Parel Basilica, Chungam St Mary’s and Thrissur Taluk Office. Wide approaches taper into narrower bridges. Lane offsets follow the width change and bridge collisions line up with the outer railings. It creates a content-addressed archive under `public` and a matching index under `baked`. A build made without these files generates geometry while driving. The same generator covers roads beyond the baked regions.

To target particular locations, use `npm run bake -- --at 9.9676,76.3202`. Repeat `--at` for additional locations. Each run replaces the active index. Run the default bake again to restore the district set. The experimental `--all` option processes every indexed cell and needs much more time and disk space.

Serve the built index and matching archive together with HTTP byte ranges enabled. The worker caches up to 96 MiB of compressed chunks in browser storage when available. The live map, elevation and multiplayer services still require the server.

## Graphics and testing

120 Hz mode targets 8.33 ms per frame. On a desktop, 120 Hz and Auto start at 84% internal scale, sharpen the final image and adapt to frame time. The lower limits are 76% and 74% respectively. Those modes cap output at the pixel count of 1920 × 1080 while maintaining the viewport aspect ratio. Fast and constrained Auto use a 720,000 pixel budget. Native, FSR 1, Temporal and Fast are separate options. Hardware, weather, dense towns and other applications affect the frame rate.

Physical surfaces require PBR textures, including lower detail models. See [the project rules](agents.md). Run `node lod.mjs gt` from the frontend to rebuild the GT chase mesh from its full model.

Run `npm test` in the frontend and `go test ./...` in the backend. With Chrome and Python Playwright installed and the server running, run `backend/.venv/Scripts/python backend/tools/drive_check.py` from the root. This short route check covers all 14 districts at 1180 × 705. A 1080p benchmark requires a separate drive at that output size.

See [credits](frontend/public/credits.txt). The supplied DeLorean has non-commercial share-alike terms. Review model, brand and data rights before publishing or enabling paid advertising.
