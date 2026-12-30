# Kerala Drive

Built by [Christopher Joshy](https://github.com/christopherjoshy) · SJCET

[Contribution-only license](LICENSE) · You may work locally to prepare and test contributions. Independent use and hosting require written permission. Third-party materials retain their own licenses.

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

Open [the game](http://127.0.0.1:8081/) or [force WebGL2](http://127.0.0.1:8081/?renderer=webgl) to test the fallback renderer. Rebuild the frontend and reload after edits. Restart Go for server changes.

Use WASD or arrows, Space for the handbrake, C for the camera, E to walk or enter, B for a lift, M for the map, F to recover, V to mute or unmute nearby voice and Esc for settings. Voice is opt-in. Press V to enable the microphone on localhost or HTTPS. The game remembers the choice. You can also mute individual players.

On foot, the camera starts in third person. Move the mouse or drag on touchscreens to look around. Press I for the pistol, hold the right mouse button to aim and use the left button or L to fire. Press R to reload. Escape releases the mouse. **Player duels** in Controls requires both players to opt in.

In your car, press R or open **Audio → Car radio**. Select one or more files from your device. Press R to pause or resume. The queue lasts until you clear it or reload the page. Only the optional share switch sends audio to nearby drivers. File names and original files stay on your device. Pausing, changing the queue, leaving the car or hiding the tab turns sharing off. Share only audio you are allowed to broadcast.

Choose a display name on the first visit. A first-party cookie remembers it for one year. Change it under **Drive → Change username**. Names are public, can repeat and support Malayalam. The server uses separate session IDs for reconnection and mute controls. The full map shows online drivers across Kerala and lets you search by name. Nearby names also appear above vehicles and walkers and on the minimap.

Select a driver’s nameplate or search for them on the map to track their live position. Press J for jobs and X for nearby actions. Deliver pizza or tea, fish on foot, pay a bus fare, drive a route or go on patrol. The map distinguishes gameplay stops from surveyed places. At dealerships you can spend earnings on a fleet of 26 cars. The server stores your balance, owned cars and current selection in `backend/data/player-progress.jsonl`. Your browser keeps the anonymous profile key in local storage for this server. Clearing site data loses access to that progress. A display name alone cannot restore it.

**Audio** lists drivers within 1.5 km. Voice and shared music fade with 3D distance. Text reaches 25 m. Green microphone icons mark current speech. There is no fixed speaker limit. Slow connections can drop voice frames to preserve movement updates. Adjust master volume, effects, engine and tyres, ambience, nearby players and NPC dialogue separately from 0% to 200%. A limiter protects the mix. Device speech synthesis caps dialogue volume. **NPC voices** separately toggles nearby pedestrian dialogue and remembers the choice. Dialogue uses cached Malayalam clips with local Malayalam speech and caption fallbacks. Roads, weather, horns, elevation and walking or driving affect what you hear.

The Go server manages shared traffic identities. One nearby client simulates each vehicle on mapped roads. Other clients interpolate its position. The server can transfer control when a driver leaves. It validates updates, retains recent contacts for delayed impacts and shares horns, bus liveries and passenger assignments. The motion-v2 protocol carries the age of each driver's pose. Clients estimate the server clock from round trips and use a short [snapshot interpolation](https://gafferongames.com/post/snapshot_interpolation/) buffer. Weather, celestial motion, pedestrians and animals also use shared time. Clients may show slightly different positions during motion or handover.

Steer manually and hold Shift to boost or sprint. With the manual gearbox enabled, Q shifts up and Z shifts down. The cockpit shows the gear shift and live instruments. The suspension samples the surface under all four wheels and follows the current bridge deck. To find an exact location on the map, paste decimal coordinates such as `9.9676, 76.3202` or search for `Pala church` or `KSRTC Pala`. Names can also be searched in Malayalam. Fast travel uses a nearby public road.

In settings you can switch between petrol, turbo and electric powertrains, record up to three minutes of driving and play a local ghost. Saving another drive replaces the last one in this browser. Touch devices can opt into tilt steering.

The 16 road cars have individual steering, tyre and body roll tuning. S or the down arrow engages the service brakes. ABS regulates the front and rear axles separately. Keep the brake pressed after stopping to reverse. The handbrake still lets the rear tyres slide.

During a pursuit at tier two or higher, police can place a portable barricade in one lane on a suitable stretch of road. Direct impacts can knock over freestanding direction and place signs at 15 km/h, palms at 25 km/h, portable barricades at 30 km/h, roadside lamps at 40 km/h and broadleaf trees at 45 km/h. A glancing blow transfers less speed. Damage is local to the session. Bridge railings, structural columns, utility poles, advertising frames and building signs remain fixed.

### Routes and sightseeing

Press **M** and open **Travel book** to see 45 photographed places ordered by distance. Choose a landmark or map pin, select the elevation chart to fit the route, then choose **Drive route**. The chart samples terrain height. The route follows public driving links to a nearby approach and the last stretch may be on foot. Reopen the map to clear the pin. Job routes and live driver tracking have priority. The book remembers visits in local browser storage after the player drives or walks away from the spawn point.

The first route loads a compressed OpenStreetMap graph of roughly 27 MB in a worker. To regenerate it from the same extract as the road mesh, run `backend/.venv/Scripts/python backend/tools/navigation.py` from the repository root and rebuild the frontend. The compiler reads `backend/data/kerala.osm.pbf` using osmium, NumPy and SciPy and writes `frontend/public/navigation.gz`. See [OpenStreetMap attribution and ODbL terms](https://www.openstreetmap.org/copyright). Routes use shared OSM nodes, way directions and access tags. The game does not process turn restriction relations or live closures. If no route is available, the guide shows the direct bearing.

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

The game builds vehicles and interiors in code. Raw vehicle archives, the full offline GIS inputs, the local elevation and spatial packs and baked geometry remain outside Git. For a local server, use the prepared workspace or rebuild the GIS inputs first. See [source coverage and build order](docs/architecture.md).

## Bake the map locally

Run these commands from `frontend` with the prepared map data available. Use `npm run textures` to rebuild the compressed KTX2 textures when the source maps change.

From the repository root run `backend/.venv/Scripts/python backend/tools/relief.py` after preparing `backend/data/elevation.bin` with `height.py`. This mosaics the [Copernicus GLO-30 surface model](https://registry.opendata.aws/copernicus-dem/) onto a zoom 12 grid with roughly 37 m spacing. The outer buffer blends into the older Terrarium raster. Trees and buildings can affect these surface measurements. Road grades and bridge profiles remain estimates.

Run `backend/.venv/Scripts/python backend/tools/grades.py` against that same `relief.bin` and the enriched road network. From `frontend` run `npm run elevation` to regenerate the overview and overlapping grids. Commit `public/elevation` and `public/grades.gz` together. Rebuild the travel map street previews with `node streets.mjs` when the road network changes. The offline bake reads the complete relief raster.

The [illustrated loading screen](docs/menu-art.md) shows completed files and bytes read for each tracked stage. Cache hits count as files and HTTP decompression can change byte counts. During drives, the game [splits collision indexing across frames](https://web.dev/articles/optimize-long-tasks) and swaps the complete replacement into use.

```powershell
npm run bake
npm run validate:bake
npm run build
```

The default bake covers district starts and selected routes including both ends of Nedumudy Bridge, Vyttila, Athirappilly Falls, photographed landmark areas including Thampanoor terminal, Ananthapuri Hospital, Mar Sleeva Medicity, St Thomas High School in Palai and St George’s Church in Aruvithura, plus the College of Engineering Trivandrum computer science block, Parel Basilica, Chungam St Mary’s and Thrissur Taluk Office. Wide approaches taper into narrower bridges. Lane offsets follow the width change and bridge collisions line up with the outer railings. It creates a content-addressed archive under `public` and a matching index under `baked`. A build made without these files generates geometry while driving. The same generator covers roads beyond the baked regions.

To target particular locations, use `npm run bake -- --at 9.9676,76.3202`. Repeat `--at` for additional locations. Each run replaces the active index. Run the default bake again to restore the district set. The experimental `--all` option processes every indexed cell and needs much more time and disk space.

Serve the built index and matching archive together with HTTP byte ranges enabled. The worker caches up to 96 MiB of compressed chunks in browser storage when available. The live map, elevation and multiplayer services still require the server.

## Graphics and testing

Every mode starts at the display's native device pixel ratio. Native locks that resolution. Adaptive modes can reduce the scene buffer after two slow seconds and recover after four seconds of sustained headroom. Auto also detects high-refresh displays and can scale down to 80% while above 60 FPS. Sustained drops below 55 FPS can take the scene down to 60% in any adaptive mode. The HUD stays at native resolution.

Auto and Fast sharpen scaled frames during the final colour pass. On WebGPU adapters with renderable RG11B10 float targets, they also use four bytes per HDR colour sample while retaining source alpha for blending. Other adapters keep the full half-float buffer. The [FSR 1](https://gpuopen.com/fidelityfx-superresolution/) setting retains its dedicated spatial upscaling and sharpening passes.

Desktop Auto, Native and FSR 1 use 4× MSAA. The FSR 1 preset adds contrast-adaptive sharpening at native resolution. Saved Temporal settings migrate to FSR 1. Fast and constrained Auto use single-sample rendering. Motion blur defaults to off. Auto and Fast reuse reflections and shadow maps between small camera movements. Desktop Auto keeps 2K asphalt alongside compact scanned PBR maps. Fast uses compact scans throughout. The sky uses a single-scattering Rayleigh approximation with air density changing by altitude and a longer optical path near the horizon.

The renderer culls individual grass clumps and plants outside the camera or behind solid walls. Offscreen trees can still cast shadows. Distant street blocks omit subpixel trim using a shorter range of the same triangle index buffer. Close views and the sun shadow pass keep the complete geometry. The map worker packs normals to signed 16-bit components while preserving positions, heights, UVs and collision geometry. The game integrates sky lighting once for rough foliage and distant slopes. Near and distant traffic use procedural 3D models. Trees, crops, hedges and grass are instanced geometry. The game supplements mapped trees with estimates from height and vegetation data. Street furniture, planting beds, awnings and interiors are artistic interpretations.

Vite removes unused exports during production builds. The three mirrors use different parts of one rear view, updated independently of the main camera.

Physical surfaces require PBR textures, including lower detail models. See [the project rules](agents.md).

Run `npm test` in the frontend and `go test ./...` in the backend. With Chrome and Python Playwright installed and the server running, run `backend/.venv/Scripts/python backend/tools/drive_check.py` from the root. This short route check covers all 14 districts at 1180 × 705. Use `sync_check.py` for the two-client KSRTC handover, `mobile_check.py` for touch and simulated voice, and `resolution_check.py` for native rendering and recovery from throttling on both graphics backends.

For a repeatable driving sample run `backend/.venv/Scripts/python backend/tools/perf_check.py` separately. It checks WebGPU Auto at 1080p in daylight, WebGL2 Auto at 720p in rain and WebGL2 Fast at 844 × 390 with touch emulation. Each run measures 2.4 seconds of acceleration, reports frame times and saves screenshots under `backend/data`. Use the same power settings for comparisons. Touch emulation still uses the computer's GPU.

Use `--desktop` to compare Auto and Fast in dry and rainy conditions at 1080p after warm-up. Use `--sunset` to compare the sky on both renderers at 720p. The `canvas` field shows the output size and `scene` lists the internal sizes used during the drive. Optional `--discrete` requests the dedicated GPU for this temporary Chrome session. `--uncapped` measures rendering throughput with browser frame limiting disabled. The `drained_fps` result includes waiting for queued GPU work to finish. A display can only present as many distinct frames per second as its refresh rate allows.

The frame budget follows [MDN's browser rendering guidance](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame), [Chrome's adapter selection guidance](https://developer.chrome.com/docs/web-platform/webgpu/troubleshooting-tips) and [WebGPU Fundamentals on GPU timing](https://webgpufundamentals.org/webgpu/lessons/webgpu-timing.html). For constrained devices see [Android vertex data management](https://developer.android.com/games/optimize/vertex-data-management), [Arm's guide to framebuffer bandwidth](https://developer.arm.com/community/arm-community-blogs/b/mobile-graphics-and-gaming-blog/posts/mali-performance-2-how-to-correctly-handle-framebuffers) and [WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices).

See [credits](frontend/public/credits.txt). The supplied DeLorean has non-commercial share-alike terms. Review model, brand and data rights before publishing or enabling paid advertising.
