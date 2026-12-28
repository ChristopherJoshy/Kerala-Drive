# Kerala Drive

## Required rendering rule

Every physical surface must use textured physically based rendering (PBR). This applies to new and existing assets, imported models, procedural geometry, every level of detail, and Fast mode. Keep this rule when optimizing for Intel and mobile.

- Use Three.js standard or physical materials, or their node equivalents. Use authored PBR maps where available. For generated surfaces, sample a material-specific procedural texture for roughness, relief or both. A flat colour and a constant roughness alone are insufficient.
- Keep albedo and emissive colour textures in sRGB. Keep normals, ambient occlusion, roughness and metallic data linear. Use OpenGL tangent-space normals. Read packed ARM as red occlusion, green roughness and blue metalness. Dielectrics such as water, soil and concrete stay nonmetallic when wet.
- Preserve authored UVs and texture maps. Supply stable coordinates for missing UVs. Reuse textures, use mipmaps for minification, and check for seams at distance and after the floating origin moves.
- Build trees, grass and crops from geometry. Use procedural surface detail without foliage sprites.
- The HUD, sky, atmospheric particles and contact shadow overlays are effects outside the physical surface rule.

## Checks

Run `npm test` and `npm run build` in `frontend`. For rendering changes check WebGPU and WebGL2, near and distant models, daylight and wet conditions. With the local server up, run `backend/.venv/Scripts/python backend/tools/drive_check.py` from the repository root for district coverage. Run `go test ./...` in `backend` for server changes.

Report the GPU, renderer, viewport, quality mode and driving conditions with frame rates. The Intel target is 120 FPS. Keep the 1:1 world scale, mapped road network and bridge clearances intact.
