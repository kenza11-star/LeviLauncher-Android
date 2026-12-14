# AvelisMC · MCP foundation (experimental)
This branch preserves the upstream launcher and adds a foreground-only Android HUD and a single-device relay. It is not yet a finished client or a deployed ChatGPT plugin. Upstream credits and license remain unchanged.

## Run the relay
Use Node 22+ on a host that can keep a process alive. Set AVELIS_DEVICE_TOKEN to a randomly generated secret of 32+ characters and AVELIS_AI_TOKENS to a JSON object mapping AI display names to distinct random secrets (also 32+ characters). Keep these in host environment secrets, never commit them. Run `node avelismc-gateway/server.mjs`. It listens on loopback port 8787 by default; configure a TLS reverse proxy with a stable domain. Do not expose plaintext HTTP. The relay is in-memory and single-device; restart clears activity and pending actions. No domain, deployment or OAuth service is provisioned here.

In Minecraft, tap AI LINK, enter the HTTPS gateway origin and device token, and optionally consent to movement in your own private world. The original Android launcher uses installed Minecraft; no game assets are bundled by this feature. The MCP client connects to the same domain at /mcp with its own Authorization: Bearer token. Clients that require OAuth rather than custom authorization headers need a separate OAuth adapter; ChatGPT custom plugin compatibility is not yet tested.

HUD provider glyphs are generic, not official brand marks. Names are operator-configured credential labels, not verified model identities. The HUD shows clients with authenticated MCP traffic within the last 30 seconds, not persistent socket connections. Tap the HUD to disconnect; touch input takes over locally, loss of focus or pause releases held input, and a network failure revokes movement permission. Reconnect and explicitly consent again to re-enable movement.

MCP tools: get_status and move_player (forward/back/left/right/jump, 80–800ms). A successful queue receipt is not a successful move. get_status exposes the last device acknowledgment; dispatch acknowledgment does not verify character position. Private-world consent is user attestation, not automated detection of multiplayer. Use only personal worlds, not public servers. No arbitrary commands, screen capture, mining, building, world-state reads, model APIs or background control in this foundation.

## Verify
Run `node --test avelismc-gateway/server.test.mjs`. Android device testing is mandatory: build the original project with its documented submodules and Gradle setup, verify gameplay input, HUD sizing, manual takeover, pause/focus loss and failure behavior. This branch has not been built or tested on a physical device by the authoring environment.
