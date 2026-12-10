# Supreme Town

Supreme Optimization's 3D virtual office, running in the browser. Walk around, talk to whoever is nearby, sit anywhere, restyle any desk, grab a drink, ride a go-kart and ask the team receptionists.

## Run it

```bash
npm install
npm start
```

Then open http://localhost:3210. Open it in two browser windows to see two people.

## Turn on the AI

The desk designer and the bots need an AI key in `.env`. Use one of:

```
OPENROUTER_API_KEY=your-key-here
```

or

```
ANTHROPIC_API_KEY=your-key-here
```

With OpenRouter you can also choose the model with `OPENROUTER_MODEL` (default `anthropic/claude-opus-5.5`; for Grok use `x-ai/grok-4.7`). Restart the server after changing it.

Without a key the office still works: desks use the six designs, and the bots say they are not switched on.

## Add a bot for your team

Add an entry to `config/bots.json`:

- `id`, `name`, `title`: who the bot is.
- `x`, `y`: the floor tile it stands on (the town is 46 by 44; each team's reception spot is listed as `botSpot` in `public/world.js`).
- `color`: its colour.
- `greeting`: the first thing it says.
- `system`: its personality and job, in plain English.
- `knowledge`: files it should answer from, for example `["knowledge/design-team.md"]`.

Bots only answer from their knowledge files, and say so when something is not covered. `knowledge/am-processes.md` is empty until someone pastes the AM processes into it.

## Sync bots to Notion

One Notion key covers the whole office; each bot is pointed at its own page or board.

1. In Notion, go to Settings → Connections → Develop or manage integrations, and create a new internal integration. Read content is the only permission it needs.
2. Copy its secret into `.env`:

   ```
   NOTION_TOKEN=your-notion-secret
   ```

3. Share each page or board with the integration: open it, click ••• → Connections, and add the integration. Sharing a parent page covers everything inside it.
4. Paste each link onto the right bot in `config/bots.json`:

   ```json
   "notion": ["https://www.notion.so/your-team/AM-processes-..."]
   ```

   A bot can have several links. A board (database) is read card by card, with each card's properties and page content; a plain page is read as it is.
5. Restart the server.

From each link, a bot reads the pages and boards inside it. Add `"followLinks": true` to a bot to also follow links and @-mentions to pages kept elsewhere in Notion (Amy has this on). Only do that for bots whose links point at material everyone signed in may see, because the bot can repeat anything it reads; it can only ever reach pages shared with the Notion connection. When a bot is asked something, it gets a contents list of every page plus the full text of the pages most relevant to the question.

Bots re-read Notion every 30 minutes (change with `NOTION_SYNC_MINUTES` in `.env`), and only download pages that changed. If Notion is unreachable, a bot keeps what it read last time. Limits: 600 pages per bot, 200 cards per board.

## Add things to the map

Open `public/extras.js` and add a line per thing, for example `{ item: 'sofa', x: 20, y: 29 }`. The file lists everything you can add (plants, sofas, seats, tables, rides, showpieces). To find the x and y of a spot, press G in the town and point at the floor.

Then run `npm run check`. It tells you in plain English if anything is on top of something else or can't be reached. Restart the server (or push to GitHub) to see it.

Changing the map never touches people's logins, characters or desk designs: those are saved separately in the data folder.

## Who can hear whom

- At the desks: only someone right next to you.
- In the streets and kitchen: anyone within about four squares.
- In a shared space (co-working lounge, The Afterworks, the lunch area, a team social, the meeting room): everyone in that space, and nobody outside it.

The distances are at the top of `public/world.js`.

If a microphone or camera unplugs, that person sees a warning they can click to reconnect, and the town tries again on the calls already open. Other people see "no mic" on their name instead of silence with no explanation. A call that goes quiet tries an ICE restart, then builds a fresh connection on its own. You do not have to reload. While that is happening the town shows **Reconnecting audio…**.

A camera that only some people can see is repaired the same way. The picture is attached to every call, including people who walk up while it is already on, and a shared screen stays on its own video line so it cannot take the place of the camera. If the frames stop while the call still looks connected, the town renegotiates, then restarts ICE, then builds a fresh connection, and shows **Reconnecting video…**. The camera is asked for at about 640×360 and 24 frames a second, and is scaled down when several people are in the conversation so a weak link loses detail instead of the picture. If the browser did not get the camera the first time, the Camera button asks again. Ctrl+Shift+D opens a small panel with each call's connection state and its video frames in and out. With no TURN relay configured the panel says so: those calls stay on STUN only.

A shared screen opens large for everyone else, in the space under the camera strip and above the bottom bar, fitted whole so nothing is cropped. Shrink puts it in a corner, Full screen uses the browser's own full screen (Esc leaves it), and Hide closes it on your screen only. The person sharing keeps a small preview with Stop sharing. That choice is remembered until a new share starts, which opens large again. When several people share, tabs switch between them and the newest one starts large. Clicks on the picture still reach the map, and the cameras, the bottom bar, and everyone's voice keep working. The screen is captured at up to 1920×1080 and 15 frames a second, with a higher send cap than the camera (about 2.5 Mbps) so the text stays readable. A crowd still scales that cap down, the same way the camera cap scales.

## The Traitors Christmas party

Account Management's Christmas meeting lives under the town. On Main Street, just past the bikes, a garlanded stair goes down to a candlelit castle. A hedge maze off the south edge of the lounge is part of the present hunt. The rest of the town is unchanged, including who can hear whom upstairs.

The way back up is a wide staircase on the south wall, with torches either side and a sign reading "Stairs up to Supreme Town". You arrive downstairs right in front of it. Press E there to go upstairs. A small "Stairs up" arrow in the corner points toward it. Downstairs, the gold circle around the Round Table is its own room: everyone inside it hears each other, and nobody outside the circle hears them. The lounge sofas, the bar and the supper table are three fenced rooms, each with a gate, and the seven Who Am I rooms along the north wall are separate again. The rest of the hall hears itself. A mulled-wine stand and a tinsel rug are in the hall. The big tree is the centrepiece. Coming back upstairs takes the cloak off. Press Q downstairs and you throw little Christmas trees (with a few snowflakes and baubles) instead of confetti. Gallery, on the bottom bar, enlarges everyone's camera; click a tile to focus one person, and Close gallery goes back.

**Host.** Ordinary players cannot open a vote, assign roles, start the parcel or Guess Who, or hide the presents again. Set one of these on the server (Railway variables on the `supreme-town` service):

```
TRAITORS_HOST_CODE=a-long-passcode
# Optional. Signed-in emails who are the host without typing the code.
# TRAITORS_HOSTS=ada@supremeopti.com,blair@supremeopti.com
# Optional. The seven Who Am I names, room 1 through room 7, separated by |.
# TRAITORS_FOREHEADS=Britney Spears|Johnny Depp|Santa Claus|Taylor Swift|Kim Kardashian|Beyoncé|Dwayne "The Rock" Johnson
```

Leave the code unset and nobody can host, unless their email is on `TRAITORS_HOSTS`. In the town, the host opens **Party**, types the code, and presses **I'm the host**. It lasts until they leave. Everyone else can open Party to see the present tally and read clues their group has earned. They vote from the ballot on screen, not from that panel. A role card in the corner is only on that person's own screen.

How the host runs the evening:

1. **Roles.** In Party, set each person to Faithful or Traitor and press **Save roles**. They see only their own card. Traitors see the other Traitors. Nobody else does.
2. **Round Table.** Twenty chairs inside a gold circle on the floor. **Summon to the Round Table** seats everyone who still has a role and is not marked out. Anyone marked out stands just outside the circle. Everyone sees "The Round Table is called", and the cameras switch to the gallery.
3. **Voting.** **Open vote** gives every player who is still in a ballot of the remaining names. They click one. Their cameras stay beside the ballot. Once they have clicked, they only see "Your vote is locked in". **Reveal vote** shows the tally and who voted for whom on the host's screen only. Players never see it. **Banish** or **Murder** marks someone out. They leave the next ballot, cannot vote, and stay out until **Restore**. **Reveal Faithful or Traitor** shows that person's saved role to the room.
4. **Pass the parcel.** With at least two people inside the circle, **Start pass the parcel**. The server picks a length from 20 to 35 seconds and the present keeps moving between them for that whole time, then stops on someone at random. That person's next banishment vote counts as 2, and everyone can see **Double vote** over their head. It is used up when the vote is revealed.
5. **Who Am I.** Seven rooms along the north wall, each with a pillar. The defaults are Britney Spears, Johnny Depp, Santa Claus, Taylor Swift, Kim Kardashian, Beyoncé and Dwayne "The Rock" Johnson. The host can edit those names or press **Reshuffle names**. **Start Who Am I** begins a 5 minute clock. The Minutes box changes that length, from 1 to 30, including a round that is already running. Each pillar shows a question mark and the line "Clue givers: press E. Guesser: stay away!". Anyone who walks up and presses **E** sees that room's name in a private box on their own screen. It closes when they walk away or press **E** again. The name is never drawn in the world, on a camera, or in chat. The guesser simply does not go up to the pillar. Write up to seven clues and press **Save clues**. **Room N guessed right** gives that room the next clue, and stops at 7. **End the round** clears the round.
6. **Presents.** Seven plain cupboards are tucked around the town (a bookshelf gap, the lounge corner, the meeting room, the kitchen, by the globe, the edge of the kitchen street, and the far corner of the bar). Walk up and press **E**. The tally is on the Party button's screen and in the corner. The hedge maze, marked Present maze on the lounge floor, ends in a glowing present that is empty. **Hide the presents again** puts them all back.

## The arcade

Two cabinets in The Afterworks run Lead Volley, a 1v1 paddle game. The first person plays the computer; a second person at the same cabinet makes it head to head. New games go in `public/arcade.js`.

## Dancing, sound and decorating

- **Dance:** V or the Dance button. Everyone sees it.
- **Confetti:** Q (not while typing) throws confetti at whoever you are facing, or the nearest person if nobody is in front. Everyone nearby sees it, with both names. Once every couple of seconds.
- **Who's here:** the "here" button lists everyone, with private messages, go to, follow, wave and invite. Private messages go only to the other person and aren't saved.
- **Wave, invite over, follow:** click another person for the menu. Waves and invites aren't delivered to people set to In a meeting or Busy, and each person can send one every 2 seconds.
- **Sound:** made in the browser in `public/sound.js` (no audio files), including an original loop for the dance floor. The Sound button mutes it.
- **Decorate:** anyone can describe one thing ("a birthday cake") and the AI builds it on a single free square next to them, or in an area they pick from `DECOR_AREAS` in `public/world.js`. Things never block anyone, are saved in the data folder (`decor-items.json`), can be taken away by anyone, and disappear after 24 hours. At most 10 per area and 60 in the whole town.

## Change the town

- `public/world.js`: the floor plan. Team areas, lounge, bar, kitchen, lunch area, meeting room, chairs, rides and how far voices carry.
- `public/presets.js`: the six desk designs.
- `public/avatar.js`: outfits and hairstyles.
- `public/decor.js`: the posters and screens on the walls.
- `public/scene3d.js`: the 3D look: lighting, glow, walls, the globe, DNA and rocket centrepieces.
- `/designs.html` (open it in the browser): every desk design, outfit and hairstyle on one page.

## Settings

Copy `env-template.txt` to `.env` and fill it in. Every setting is explained in the file.

## Logins and characters

With `GOOGLE_CLIENT_ID` set, people sign in with Google. Any Google account can come in. The sign-in screen suggests `@supremeopti.com` (change the suggestion with `ALLOWED_EMAIL_DOMAIN`); that domain is not a rule. They stay signed in for 30 days. The first time, they make a character (name, shirt, hair, skin); it is saved against their email and follows them to any browser. A Google Cloud consent screen set to Internal still only allows your Workspace users, which is Google's own setting, not this app.

To get a client ID: Google Cloud Console → APIs & Services → Credentials → Create credentials → OAuth client ID → Web application. Under "Authorised JavaScript origins" add the address the office is hosted at (and `http://localhost:3210` for testing). Setting the consent screen's user type to Internal also limits it to your Google Workspace.

With no client ID, there are no logins and people just type a name. That is only for running it on your own computer.

## Slack

While someone is in the town, their Slack status says **In Supreme Town** (office emoji). When they leave, disconnect, or time out, that status is removed only if it is still the one the town set, so a status they chose themselves is left as they set it. If they already had a status, it is put back. A private channel named **supreme-town** gets a plain line, with no @mentions: "Jake has joined Supreme Town" or "Jake has left Supreme Town". If `SLACK_TOWN_CHANNEL_ID` is unset, the bot creates that private channel (or reuses it when the bot is already in it) and saves the id in the data folder. If the channel cannot be created, the account managers' channel is used instead. People who have connected Slack are invited in when they connect or enter, including everyone already connected the next time the town starts. A refresh, a second tab, or a short drop does not post twice. The town waits about a minute and a half before saying someone has left.

Connect Slack is optional. Anyone signed in can enter without it. The first time, the town offers Connect Slack and Skip for now (including when they are not on Supreme Slack). A skip is remembered for that person, on the server, against their email, so they are not asked on every visit. Connect Slack stays available from the town afterwards. People who connect do it once. With Google sign-in, the connection is remembered against their email, on any browser. Without Google sign-in, a long-lived cookie remembers that browser. If Slack later rejects a connection, they can still enter and are asked if they want to connect again. Someone who has not connected does not get a status change. The join and leave lines are still posted under their display name. Only people who have connected Slack are invited into the private channel. If the settings below are missing, the server logs a warning, hides the step, and the town still runs.

Connections are saved in the data folder (`DATA_DIR`, the Railway volume at `/data`), encrypted with the session secret. They survive restarts and redeploys. No separate database.

### Slack app

1. Create a Slack app at https://api.slack.com/apps in the Supreme Optimization workspace.
2. Under **OAuth & Permissions**, add the bot scopes `chat:write` and `groups:write`. `groups:write` is what lets the bot create the private channel and invite people. `groups:read` is optional; it is only used to find a `#supreme-town` channel the bot is already in when the saved id is missing.
3. Add the user scopes `users.profile:read` and `users.profile:write`. The read scope is how the town checks the status is still its own before clearing it.
4. Add this redirect URL: `https://supreme-town-production.up.railway.app/api/slack/callback`
5. Install the app to the workspace and copy the **Bot User OAuth Token** (`xoxb-...`). Invite the app into the account managers' channel, and copy that channel's ID (`C...`, from the channel details).
6. On **Basic Information**, copy the Client ID and Client Secret.

### Railway variables

On the `supreme-town` service, set:

```
SLACK_BOT_TOKEN=xoxb-...
SLACK_AM_CHANNEL_ID=C...
# Optional. Leave unset and the bot creates a private #supreme-town channel.
# SLACK_TOWN_CHANNEL_ID=C...
SLACK_CLIENT_ID=...
SLACK_CLIENT_SECRET=...
SLACK_REDIRECT_URL=https://supreme-town-production.up.railway.app/api/slack/callback
```

`SLACK_REDIRECT_URL` has to match the redirect URL in the Slack app exactly. Leave any of them unset and the part that needs them stays off. Connecting is optional: each person can press **Connect Slack** once, or enter without it.

## Hosting on Railway

This follows the same pattern as Vista: push to GitHub, and Railway redeploys whenever the main branch changes.

1. Put this folder in a GitHub repository (the `.gitignore` already keeps `.env`, `data` and `node_modules` out) and create a Railway project from it (New Project → Deploy from GitHub). `railway.json` tells Railway how to start it.
2. Add the settings from `env-template.txt` as Railway variables, by hand, including a `SESSION_SECRET`. A secret that is only in your local `.env` does nothing for the live site.
3. Add a volume mounted at `/data` and set `DATA_DIR=/data`, so desks, characters and the Notion copy survive redeploys.
4. Generate a domain for the service, and add that `https://` address to the Google client's authorised origins.

## Voice calls and TURN

Browsers send voice directly to each other. STUN (`stun.l.google.com`) helps them find a path. It cannot help when both people are behind a strict office network: the call connects one way, or drops mid-meeting, and only a relay (TURN) can carry the audio. The town asks the server for the relay addresses (`GET /api/ice`) and uses them for new calls. Credentials from Cloudflare or Metered are fetched on the server and cached for about an hour, so the secret never goes in the page source.

Set **one** of the following on the Railway service `supreme-town` (Variables). Railway restarts the service when you save them. Leave them all unset and calls keep working for anyone whose network allows a direct path.

### A. A TURN server you already run

```
TURN_URLS=turn:turn.example.com:3478?transport=udp,turn:turn.example.com:3478?transport=tcp,turns:turn.example.com:443?transport=tcp
TURN_USERNAME=the-username
TURN_CREDENTIAL=the-password
```

`TURN_URLS` is a comma-separated list. `TURN_USERNAME` and `TURN_CREDENTIAL` are optional only if that server does not ask for them.

### B. Cloudflare Realtime TURN

In the Cloudflare dashboard open **Realtime → TURN → Create a key**, then set:

```
CLOUDFLARE_TURN_KEY_ID=the-key-id
CLOUDFLARE_TURN_API_TOKEN=the-api-token
```

Optional. How long each issued credential lasts, in seconds (60 to 86400, default 3600):

```
CLOUDFLARE_TURN_TTL=3600
```

### C. Metered.ca

```
METERED_TURN_DOMAIN=your-app.metered.live
METERED_TURN_API_KEY=the-api-key
```

`METERED_TURN_DOMAIN` is the host only, without `https://`. The server calls `https://<domain>/api/v1/turn/credentials`.

You can set a static server and a provider together. The browser is given every address. The startup log says `TURN relay on (...)` or `No TURN relay configured`.

## Before the whole team uses it

- Browsers only allow microphones and cameras on `https` addresses (or `localhost`). Railway's domain is `https`, so that is covered once hosted.
- Calls go directly between browsers. That is fine for a handful of people standing together; a big all-hands in one spot would need a media server (LiveKit is the usual choice).
- Some company networks block direct calls, which shows up as one-way audio that used to last until a reload. A TURN relay fixes that. Set one of the options under Voice calls and TURN above. The town still runs with none of them: it uses STUN only.
- Set `GOOGLE_CLIENT_ID` before sharing the link, or anyone with it can walk in.

## Keeping it quick

The 3D view is kept light so it runs smoothly on ordinary laptops and big screens: no glow filter, no coloured lamps, no floating sparkles, drawing capped at 1.25x pixel density and 60 frames a second, and each person drawn as a handful of shapes rather than dozens. Shadows stay. The settings are at the top of `public/scene3d.js` (pixel density, shadows, and `LAMPS` for the coloured lamps) and `MIN_FRAME` in `public/main.js`.
