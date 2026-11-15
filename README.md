# Vanish — Vercel edition (General Release 7.3.1)

## Deploy your GitHub repository to Vercel

1. Replace the previous repository contents with the extracted contents of this ZIP. Keep the source subfolders. `package.json` and `vercel.json` belong in the repository root.
2. In Vercel select the **Next.js** framework, **Node.js 22.x**, and the repository root as Root Directory.
3. Use `npm ci` to install and `npm run build` to build. Leave Output Directory at the Next.js default (do not set it to `dist`).
4. Deploy the new commit.

No environment variables or new database are required. This edition uses standard Next.js, not Vinext, Vite, Wrangler, or a hidden `.openai/hosting.json` file.

## General Release 7.3.1 rules

Hosts can play on either team. A pause freezes the timer, active curse clocks, and map pins. After the host starts the return check, each player's own pin shows a return guide. The round resumes when all players have fresh fixes within 100 m of their saved positions. The host can force resume. The host can also share both teams’ map pins, which alerts everyone else in the room.

Set the head start to 0 to begin the hunt immediately. Hide or show Thermometer points A and B in the hider prompt, in Clues, or with the eye button on Field. Question settings are available before and during a round. Radius rewards default to draw 3 pick 1, thermometer to draw 2 pick 1, matching to draw 2 pick 2, measuring to draw 3 pick 2, and tentacles to draw 4 pick 2. Photo questions ask for the sky, ground, surroundings, or a custom subject. The default reward is draw 1 pick 1 and increases to draw 2 pick 1 after a hunter enters a hiding zone. Hunters can open the submitted photo in Clues. If uploads are off, share the photo outside Vanish and add a note. The first confirmed hider reply is used. Unsure, mixed, or unable-to-photograph replies skip the question reward. Proof videos are compressed on compatible browsers before upload.

Hunters can draw exclusions and restorations on Field, undo individual markings, and switch automatic clue markings off. Radius, thermometer, quadrant, neighbourhood, measuring and tentacles answers can narrow the field. Thermometer divides the field at the perpendicular midpoint. Measuring keeps or excludes the union of circles around the mapped category pins. Tentacles excludes 1 km on N/A or keeps the part of that circle closest to the reported pin. The Clues log can open thermometer points A and B or a Tentacles answer pin on Field. See PLACE-SOURCES.md for the public reference datasets and coverage.

Use Manage room to transfer ownership, set or lift a session ban, change roles during a round, or swap two opposing players at once. Notification sounds and volume are in Personal settings.

## Shared hand and alerts

The shared hider hand starts with five slots. If a reward or card effect takes it over the limit, use or discard cards in Cards before keeping another question reward. Draw 1 Expand 1 has two copies and adds a slot for the rest of the round. Fixed discard casting costs always require other cards; explicit whole-hand costs still discard the whole hand.

Egg Partner uses 0.10 relative draw weight and MOVE uses 0.33, compared with 1.00 for other cards. Draws are weighted without replacement, including reshuffled discards. Exact probabilities depend on the cards remaining.

Core game updates go to players who need to act. The player who took the action does not receive a repeat confirmation. Dismissing an update acknowledges it for that player.

## Multiplayer hosting

Your Vercel site forwards game and proof requests through its own `/api/game` and `/api/media` endpoints to your existing game server at https://vanish-vancouver.abloomsnipe74.chatgpt.site. Rooms, locations, logs, cards, scores and proofs are stored there and sync across devices. Keep that server running and publicly accessible.

The relay forwards the room session token and request body; it does not forward browser cookies or platform sign-in credentials. The original game server still enforces teams, hidden locations, catch distances, room expiry and authorization. The default server has its existing room creation/join rate limits.

Sessions are saved separately for each website origin: open the same Vercel URL on all devices and enter the room code there. An existing room can be joined before it starts; a running session cannot be transferred between website origins.

To use another compatible game server later, optionally set `GAME_API_ORIGIN` in Vercel and redeploy. This is a server-only value; do not add a `NEXT_PUBLIC_` prefix.

## Local use

Requires Node.js 22.x. Run `npm ci`, `npm test`, `npm run build`, then `npm start`. For development use `npm run dev`.

## Included behavior

The host can cancel in the lobby, during hiding or during the hunt. Cancellation stops the round for everyone without recording a score. The host can review the round log or set up a new round in the same room.

The map and transit controls appear on Field. Hunters enter their route when boarding. Hiders can save two nearest-stop routes. Show all locations for safety ends Tourist Trap. Disable in-app photo uploads in Game settings to use external photo proof notes. Save the exact player name `admin_testing123` in Personal settings to reveal **Solo test**. Load a card and its payment cards, then use the normal casting controls. Open Deck to see every card type, copy count, full rules and casting cost. Use Move hider or Move hunter and tap the Field map to place either simulated player. Switch between hider and hunter, let the clock count down in real time or fast-forward it, and use sample or local proof. The test lives in browser memory and exits without changing a live room. The name is a shortcut for opening the local test, with no permissions on the game server.

Host-approved spectators see all locations, cards and the round log. Rooms support up to 20 people total, including spectators. Spectators do not require GPS. Hosts can set the starting GPS accuracy and select individual card types. Radius questions allow a fresh GPS fix accurate to 250 m or better. Catches can be recorded at any separation with fresh GPS up to 100 m uncertainty for both players. The round log records the approximate distance. Hider radius prompts include a temporary map of the question circle. The Field map shows last-known pins and sync times for locations visible to each player.

Gambler’s Feet separates the hider’s one-time 2d6 casting cost from the seeker’s repeatable 1d6 movement roll. Only seekers see the movement control while the curse is active. Cards show brief descriptions and costs in a compact grid.

The default deck has 79 cards. The host can adjust individual quantities in Game settings. Hiders complete casting prerequisites through Cards before effects activate, which also includes timed effects, dice, transit and proof controls. Physical tasks and Wordle use opposing-team proof review. Bird Guide measures uploaded video lengths and caps the target at five minutes. Videos must be MP4, MOV or WebM, up to 24 MB. Photo and video proofs are restricted to eligible players and approved spectators.

Time bonuses belong to the hiders. Hunt time starts at zero after the head start. Flat bonuses add to hunt time before percentage bonuses multiply the hiders’ score. Flat cards pay their listed minutes. Percentage cards pay their percentage of the current hunt score, including used bonuses. Free questions skip the normal reward. Plentiful Reward costs one discard and adds one card to the hand after each of the next three questions. MOVE freezes seekers, shares old centers and retires earlier map clues before the new centers are anchored.

The ZIP has no enclosing project folder. Required source subfolders are preserved. Future iterations should include an updated downloadable ZIP.
