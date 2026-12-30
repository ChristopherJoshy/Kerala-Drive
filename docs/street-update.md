# Street interactions and cockpit checks

## Playing

- Press **E** to step out. Move the mouse or drag on touchscreens to look around. **C** toggles the walking camera. **N** waves. A nearby pedestrian can turn to you, stop, respond and resume their route.
- Look for striped roadside counters near chai stops and mapped shops. Use **K** in front to grab a packet or put it back. A witness can approach and swing. Step away to dodge. The packet is a local prop with no resale value. The separate tea shift and wallet are server-managed.
- **P** throws a confetti popper. Nearby bystanders can react. Players who both turn on kidnapping and pranks can see a shared confetti reaction within 6 m. Muting, a target cooldown and proximity checks apply.
- **I** draws or holsters the pistol. Hold right click to aim. Left click or **L** fires. Press **R** for an early reload. The mobile fire button also supports dragging to aim. The pistol holds eight rounds. Players have 100 health and take 25 per hit in mutual duels. Pedestrians take 34. The server checks PvP targets, range, facing, shot timing and ammo. The client handles scenery obstruction and pedestrian health. A downed player recovers at a hospital with brief protection.
- **G** offers a ride when stopped or a carry when walking. **U** releases, hold **Y** and move the mouse to aim a throw up to 8 m (drag the throw button on mobile) and **T** straps a passenger to a parked car for ₹100. Opted-in grabs trigger a short red vignette and a separate camera. Pull **A D D A** to undo a forced tie. Players may disable this mode at any time.
- A landing at 14 m/s or more on foot triggers an arcade blast and hospital recovery. Water and controlled shore transitions are excluded. Police detention uses a short camera sequence following a confirmed arrest.

## Scope

The private profile journal saves a return point on disconnect. A normal join uses a nearby mapped road. A pending job, enforced spawn or graphics recovery takes priority. The startup wait for a return hint is bounded. Client-side pedestrian encounters keep the last 64 witnesses per local driver name for 30 minutes. This is separate from multiplayer traffic-driver memory. The four-zone body solver deforms painted panels and changes handling. It does not simulate each structural beam.

The animation design uses timed poses over an existing limb mask, with an approach, contact and release phase for actions. Design references include Epic's [blend nodes](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-blueprint-blend-nodes-in-unreal-engine), [Sequencer](https://dev.epicgames.com/documentation/en-us/unreal-engine/sequencer-cinematic-editor-unreal-engine) and [perception age and expiration](https://dev.epicgames.com/documentation/en-us/unreal-engine/ai-perception-in-unreal-engine). Implementation uses Three.js and the existing Go service.

## District references

The gestures, snack jokes and arguments are fictional. Each pedestrian uses the local district context, independent of appearance. References for settings, produce and landmarks include the district administrations of [Thiruvananthapuram](https://trivandrum.nic.in/en/about-district/), [Kollam](https://kollam.nic.in/en/about-district/), [Pathanamthitta](https://pathanamthitta.nic.in/en/about-district/), [Alappuzha](https://alappuzha.nic.in/en/about-district/), [Kottayam](https://kottayam.nic.in/en/about-district/), [Idukki](https://idukki.nic.in/en/tourist-place/munnar/), [Ernakulam](https://ernakulam.nic.in/en/about-district/), [Thrissur](https://thrissur.nic.in/en/), [Palakkad](https://palakkad.nic.in/en/), [Malappuram](https://malappuram.nic.in/en/about-district/), [Kozhikode](https://kozhikode.nic.in/en/about-district/), [Wayanad](https://wayanad.nic.in/en/about-district/), [Kannur](https://kannur.nic.in/en/tourist-places/) and [Kasaragod](https://kasargod.nic.in/en/tourist-place/bekal-fort/). The Kollam chips dispute comes from the player's suggested scenario.

## Reproduction

Use an isolated local server and a separate profile journal. Run the Python scripts in `backend/tools` against its local URL. `carry_check.py` uses two Chrome profiles. `scene_check.py` checks the arrest, fine, private return. `street_check.py` instruments only the local browser response to place a walker near a counter and simulate a drop. `fleet_views.py` uses Vite on port 5182 to render each model from five angles. The real mirrors require the in-game cockpit camera.
