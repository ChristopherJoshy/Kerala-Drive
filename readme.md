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

Choose a display name on the first visit. A first-party cookie remembers it for one year. Change it under **Drive → Change username**. Names are public, can repeat and support Malayalam. The server uses separate session IDs for reconnection and mute controls. The full map shows online drivers across Kerala and lets you search by name. Nearby names also appear above vehicles and walkers and on the minimap.

**Audio** lists drivers within 1 km, including people outside the 500 m visual range. Voice fades with 3D distance. Text reaches 25 m. Green microphone icons mark current speech. There is no fixed speaker limit. Slow connections can drop voice frames to preserve movement updates. Press R to toggle the radio. **NPC voices** separately toggles nearby pedestrian dialogue and remembers the choice. Dialogue uses local device voices in Malayalam, Indian English or another English variant, in that order. It stays silent if none is available. Roads, weather, horns, elevation and walking or driving affect what you hear.

The Go server manages shared traffic identities. One nearby client simulates each vehicle on mapped roads. Other clients interpolate its position. The server can transfer control when a driver leaves. It validates updates, retains recent contacts for delayed impacts and shares horns, bus liveries and passenger assignments. The motion-v2 protocol carries the age of each driver's pose. Clients estimate the server clock from round trips and use a short [snapshot interpolation](https://gafferongames.com/post/snapshot_interpolation/) buffer. Weather, celestial motion, pedestrians and animals also use shared time. Clients may show slightly different positions during motion or handover.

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

Run `sudo systemctl restart kerala-drive` when the world is empty. This clears in-memory sessions. Check that the browser receives a WebSocket welcome from `/world` and can load `/hospitals.json`, `/cover/`, `/tiles/` and `/infill/`. The public data routes must permit cross-origin reads. An HTML fallback on these routes will break loading.

The VPS serves game data only. Its root path returns 404. Keep the optional baked map on the data server at `/baked/index.json` and `/baked/kerala-<id>.pak`. Enable byte ranges and expose the `Content-Range` response header to browser clients. Publish the index after verifying the archive. With no index the client generates geometry locally.

A fresh clone already contains the runtime vehicle assets. Raw vehicle archives, the full offline GIS inputs, the local elevation and spatial packs and baked geometry remain outside Git. For a local server, use the prepared workspace or rebuild the GIS inputs first. See [source coverage and build order](docs/architecture.md).

## Bake the map locally

Run these commands from `frontend` with the prepared map data available. Use `npm run textures` to rebuild the compressed KTX2 textures when the source maps change.

Run `npm run elevation` after changing `backend/data/elevation.bin`. Commit the overview and overlapping grids under `frontend/public/elevation` together. The browser loads the overview and nearby grids from the frontend. The offline bake still reads the complete raster. The [illustrated loading screen](docs/menu-art.md) shows completed files and bytes read for each tracked stage. Cache hits count as files and HTTP decompression can change byte counts. During drives, the game [splits collision indexing across frames](https://web.dev/articles/optimize-long-tasks) and swaps the complete replacement into use.

```powershell
npm run bake
npm run validate:bake
npm run build
```

The default bake covers district starts and selected routes including both ends of Nedumudy Bridge, Vyttila, Athirappilly Falls, photographed landmark areas including Thampanoor terminal, Ananthapuri Hospital, Mar Sleeva Medicity, St Thomas High School in Palai and St George’s Church in Aruvithura, plus the College of Engineering Trivandrum computer science block, Parel Basilica, Chungam St Mary’s and Thrissur Taluk Office. Wide approaches taper into narrower bridges. Lane offsets follow the width change and bridge collisions line up with the outer railings. It creates a content-addressed archive under `public` and a matching index under `baked`. A build made without these files generates geometry while driving. The same generator covers roads beyond the baked regions.

To target particular locations, use `npm run bake -- --at 9.9676,76.3202`. Repeat `--at` for additional locations. Each run replaces the active index. Run the default bake again to restore the district set. The experimental `--all` option processes every indexed cell and needs much more time and disk space.

Serve the built index and matching archive together with HTTP byte ranges enabled. The worker caches up to 96 MiB of compressed chunks in browser storage when available. The live map, elevation and multiplayer services still require the server.

## Graphics and testing

Every mode starts at the display's native device pixel ratio. Native locks that resolution. Other modes reduce the internal scene only after two consecutive one-second samples below 30 FPS. [FSR 1](https://gpuopen.com/fidelityfx-superresolution/) restores the output size. The internal scale bottoms out at 60% and increases in ten percentage point steps after four samples at or above 36 FPS. The HUD always stays at native resolution.

Desktop Auto, Native and FSR 1 use 4× MSAA. The FSR 1 preset adds contrast-adaptive sharpening at native resolution. Saved Temporal settings migrate to FSR 1. Fast, constrained Auto and 120 Hz use a lightweight spatial edge filter. Motion blur defaults to off. Auto and 120 Hz reuse reflections and shadow maps between small camera movements. They keep 2K asphalt alongside compact scanned PBR maps. Fast uses compact scans throughout. The sky uses a single-scattering Rayleigh approximation with air density changing by altitude and a longer optical path near the horizon.

The renderer culls plant batches outside the camera and individual plants hidden behind solid walls. Shadow casters and reflected views have separate visibility requirements. The map worker packs normals to signed 16-bit components while preserving positions, heights, UVs and collision geometry. The game integrates sky lighting once for rough foliage and distant slopes. Nearby vehicles retain their geometry. Distant traffic shares a single draw call with 16 baked directions per model. After changing the traffic meshes, run `npm run impostors` in `frontend` and commit both WebP atlases and `src/trafficAtlas.json`.

Vite removes unused exports during production builds. The radio loads on demand. Fast and constrained Auto synthesize a short instrumental loop in the browser when you turn on Backwater FM. Other modes play Monsoon FM.

Physical surfaces require PBR textures, including lower detail models. See [the project rules](agents.md). Run `node lod.mjs gt` from the frontend to rebuild the GT chase mesh from its full model.

Run `npm test` in the frontend and `go test ./...` in the backend. With Chrome and Python Playwright installed and the server running, run `backend/.venv/Scripts/python backend/tools/drive_check.py` from the root. This short route check covers all 14 districts at 1180 × 705. Use `sync_check.py` for the two-client KSRTC handover, `mobile_check.py` for touch and simulated voice, and `resolution_check.py` for native rendering and recovery from throttling on both graphics backends.

For a repeatable driving sample run `backend/.venv/Scripts/python backend/tools/perf_check.py` separately. It checks WebGPU Auto at 1080p in daylight, WebGL2 Auto at 720p in rain and WebGL2 Fast at 844 × 390 with touch emulation. Each run measures 2.4 seconds of acceleration, reports frame times and saves screenshots under `backend/data`. Use the same power settings for comparisons. Touch emulation still uses the computer's GPU.

Use `--desktop` to compare 120 Hz and Fast in a 1080p viewport. Use `--sunset` to compare the sky on both renderers at 720p. The reported canvas dimensions show the output resolution. Optional `--discrete` requests the dedicated GPU for this temporary Chrome session. `--uncapped` measures rendering throughput with browser frame limiting disabled. The `drained_fps` result includes waiting for queued GPU work to finish. A display can only present as many distinct frames per second as its refresh rate allows.

The frame budget follows [MDN's browser rendering guidance](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame), [Chrome's adapter selection guidance](https://developer.chrome.com/docs/web-platform/webgpu/troubleshooting-tips) and [WebGPU Fundamentals on GPU timing](https://webgpufundamentals.org/webgpu/lessons/webgpu-timing.html). For constrained devices see [Android vertex data management](https://developer.android.com/games/optimize/vertex-data-management), [Arm's guide to framebuffer bandwidth](https://developer.arm.com/community/arm-community-blogs/b/mobile-graphics-and-gaming-blog/posts/mali-performance-2-how-to-correctly-handle-framebuffers) and [WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices).

See [credits](frontend/public/credits.txt). The supplied DeLorean has non-commercial share-alike terms. Review model, brand and data rights before publishing or enabling paid advertising.
