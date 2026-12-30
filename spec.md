# The Greatest Clash: Build Specification

A build spec for a local, multi-device party game show with a host console, a TV display, one phone per team and an optional AI voice co-host. It is written so that another engineer or coding agent can rebuild or extend the app.

**License.** This project, including this file, is free for noncommercial use only. See `LICENSE.md`.

**How to use this file.** It defines behavior. Exact content lives in this repository and is listed under "Exact content" at the end: the starter theme, stylesheet, prompts, sound generator and QR encoder. "Must" marks a requirement.

---

## 1. Product summary

- Players sign up on their phones with a name, family name, age and optional photo. The engine deals them into 2 to 6 random teams, balanced by age and mixed across families.
- One human host runs the show. Jessica, an AI co-host with a voice, is optional and off unless a key is given at startup.
- All content comes from a **theme**: title, host, colors, teams, rounds, questions, rules and wheel.
- The screens are served by one small server on the host's computer over private Wi-Fi:

| Screen | URL | Who | Purpose |
|---|---|---|---|
| Host console | `/host#<HOST_TOKEN>` | Host (Mac, optionally phone) | Runs everything. Sees answers. |
| TV | `/tv` | The room | Audience display. Never shows a secret early. |
| Team phone | `/team?code=<CODE>` | One phone per team | Buzz, answer, wager, vote, play cards, spin. |
| Sign-up | `/signup` | Every player's own phone | Name, family name, age, photo. Lobby only. |
| Home | `/` | Anyone | Links to sign-up, team and TV. |

- The starter theme has seven rounds: Emoji Movies, Think Like the Crowd, The Impossible Estimate, 60-Second Madness, Most Likely To, World News Rewind, The Final Gamble.
- Extras: animated team reveal, power cards, bonus wheel, rematch opening, random balanced teams.

### Hard constraints
1. **Zero dependencies.** Python 3.9+ standard library on the server. Plain HTML, CSS and JavaScript in the browser: no build step, framework, CDN, web font or npm/pip package.
2. **Works offline** on the LAN. Only the voice feature needs the internet.
3. **The server is authoritative.** Clients send intentions and never compute scores, timers or outcomes.
4. **Fully playable without an API key.** With no key there must be no trace of Jessica on any screen. With a key, voice failure must never block the game.
5. **No leaks.** Answers, private submissions, wagers and upcoming reveals never reach a non-host client early, even inside JSON.
6. Family-friendly tone everywhere.

### Out of scope
Public internet hosting, TLS, user accounts, databases, music, avatar lip-sync, and AI scoring or judging.

---

## 2. Files

```
server.py            HTTP server, auth, photos, OpenAI Realtime gateway, command line
game.py              Game state, sign-up, rules, scoring, persistence, role-based views
roster.py            Theme loading and validation; the team balancer
themes/<name>/       theme.json, questions.json, rules.json, wheel.json, roast.txt
data/                Created at runtime and ignored by git: show_state.json, photos/
static/              index.html; app.js (host, TV, phone); signup.js; face.js and voice.js
                     (co-host only); qr.js; style.css; cohost.svg; sound-1..8.wav
make_sounds.py       Generates the sounds
Start.command        Mac launcher
tests/               Unit, HTTP and browser tests
docs/THEMES.md       Theme format for authors
LICENSE.md           PolyForm Noncommercial 1.0.0
```

---

## 3. Server

### 3.1 Startup
Flags: `--theme`, `--new-theme NAME`, `--check`, `--host-name`, `--demo`, `--no-ai`, `--no-save`, `--data DIR`, `--port N`, `--lan-ip IP`, `--no-browser`.

1. Choose the theme: the flag, or a numbered menu if there are several and a person is at the keyboard, or `starter`.
2. Validate every theme file before anything else. Report the file, round and question of a mistake in plain English and exit. `--check` stops here.
3. If `OPENAI_API_KEY` is not set, `--no-ai` was not given and stdin is a terminal, ask for the key with hidden input. **Enter means play without Jessica.** The key lives only in memory: never write it to disk or a log, or send it to a client.
4. Bind `0.0.0.0` on the requested port, or the first free one in 8780-8789. If a port is in use and its `/api/state` answers like this app, exit with "already running".
5. Load the saved show from the data folder, unless `--no-save` or `--demo`. `--demo` fills in 16 made-up players.
6. Find the LAN IP (UDP-connect a socket to `192.0.2.1:80` and read its own address; nothing is sent). `joinBase` is `http://<ip>:<port>`.
7. Print the host, TV, sign-up and phone-host links. Open the host link in Chrome, or the default browser if that fails.

Use a threading HTTP server with daemon threads, HTTP/1.1 and a listen backlog of 128. Silence errors from dropped connections.

### 3.2 Authentication
- `HOST_TOKEN = secrets.token_urlsafe(32)`, new at every launch. It travels in the URL fragment. The page moves it to `sessionStorage` (`clash.host`) and strips it from the address bar.
- Each team has a 5-character code from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` and a token from `token_urlsafe(24)`. `/api/join` swaps the code for the token, stored in `sessionStorage` (`clash.team`).
- Requests send `X-Clash-Token`. Compare in constant time.
- Any POST with an `Origin` other than `http://<Host header>` gets 403.

### 3.3 Endpoints

| Method and path | Access | Behavior |
|---|---|---|
| GET `/`, `/host`, `/tv`, `/team`, `/signup` | all | `index.html` |
| GET static files, `/sound-1.wav`..`/sound-8.wav` | all | Allow-list only, never arbitrary paths |
| GET `/api/state` | all | View for the caller's role plus `joinBase`. Host also gets `voiceAvailable` (key present **and** request is from localhost). Unknown team token: 401 |
| GET `/api/rules` | all | Parsed rules, read fresh each time, with wheel sentences appended |
| GET `/api/roast` | host | `{text}`, at most 6000 characters |
| GET `/photo/<player index>` | all | Player photo |
| GET `/jessica.jpg`, `/jessica-full.jpg` | all | Portrait; full-length picture or 404 |
| GET `/api/jessica/photos` | all | `{full: bool}` |
| GET `/api/jessica/stream` | all | Server-sent events carrying `[state, level]` |
| POST `/api/signup` | all in the lobby while sign-up is open; host any time in the lobby | `{name, family, age, photo?, id?}` gives `{id, name}`. See 7.2 |
| GET `/api/signup?id=` | holder of the private id | That person's own details |
| POST `/api/join` | all | `{code}` gives `{token}` |
| POST `/api/action` | host or team | `{action, key, ...}` gives `{ok, state}` |
| POST `/api/jessica` | host | Presence update, returns `{ok, owner}` |
| POST `/api/realtime?voice=` | host on localhost | SDP offer in, SDP answer out (201) |

When Jessica is off, every `jessica` path returns 404.

Request bodies are 1 to 262144 bytes, or 3,000,000 for sign-up, otherwise 413. Read an oversized body before answering, so the phone sees the message. Rule and validation errors return 400 with `{error}` of at most 250 characters. Unexpected errors return a generic 500. JSON is `no-store`. Images are `private, max-age=3600`. Always send `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.

**Co-host pictures.** Shrink once with macOS `sips` (JPEG quality 85, longest side 1400 px, or 2400 for the full-length picture). Cache in a temp folder keyed by path, modified time and size. If `sips` is unavailable, serve the original.

### 3.4 Actions
All go to `/api/action` with `action`, `key` and the fields below. Teams may send only the first group, and the server takes their team from the token, never from the body.

| Action | Fields | Notes |
|---|---|---|
| **Team or host** | | The host adds `team` where a team is needed |
| `buzz` | host: `team` | |
| `submit` | `value`; host: `team` | Answer, estimate, player index, secret or wager, depending on the phase |
| `card` | `card`, `target` for Sabotage; host: `team` | |
| `wheel_spin` | none | Only the team that was offered the spin, or the host |
| `wheel_pick` | `choice` | Team index for a gift, card name for a card |
| **Host only** | | |
| `begin` | `quick?` | |
| `shuffle` | none | New random teams. Lobby only |
| `team_count` | `count` | 2 to 6, or 0 for automatic. Lobby only |
| `signup_open` | `on` (boolean) | |
| `remove` | `id` | Remove a person and their photo. Lobby only |
| `wipe` | `confirm: "DELETE"` | Delete every person, every photo and the current show |
| `move` | `player, team` | `team: -1` means sit out |
| `swap` | `a, b` | Player indexes |
| `rename` | `team, name` | Before round one, at most 40 characters |
| `draw_next`, `draw_auto`, `draw_finish` | none | `draw_auto` toggles |
| `lobby`, `start_rounds`, `ready`, `open`, `lock`, `reveal`, `next`, `skip` | none | Show flow |
| `respin` | none | New spotlight players |
| `verdict` | `correct` (boolean) | Judges the active buzzer |
| `judge` | `team, value` | Number for physical, board line (0 = no match) for crowd, boolean for family and final |
| `next_turn`, `redo_turn` | none | |
| `count` | `delta` (1 to 20, or negative), `turn` | |
| `pause`, `resume` | none | |
| `timer` | `seconds` | |
| `adjust` | `team, delta, reason?` | |
| `announce` | `text` | |
| `replay` | none | Mystery sound |
| `card_undo` | `team, card` | During `ready` |
| `wheel` | `team` | `-1` means random |
| `wheel_dare` | `done` (boolean) | |
| `wheel_close` | none | |
| `stage` | `on` (boolean) | Jessica's entrance |
| `reset` | `confirm: "RESET"` | |

---

## 4. Game state and concurrency

One in-memory state object is guarded by a re-entrant lock.

| Field | Meaning |
|---|---|
| `format` | Save format, `3` |
| `theme`, `theme_name`, `theme_id` | Parsed `theme.json`, folder name, and a hash of the parsed theme |
| `rev` | Increases on every committed change |
| `epoch` | Random ID, new on each reset |
| `r`, `i` | Round and question index, from 0 |
| `phase` | See section 5 |
| `deadline`, `paused`, `remaining` | Timer: absolute server time, or seconds left while paused |
| `teams[]` | `name, emoji, color, score, code, token, joined, players[]` (player indexes) |
| `players[]` | `id` (private), `name, family, age, group, photo, face{x,y,zoom}, playing` |
| `signup_open`, `teams_wanted`, `manual` | Sign-up switch, chosen team count (0 is automatic), and whether the host arranged teams by hand |
| `plan[][]` | Lobby line-up per team |
| `draw` | `order[[player,team]], shown, auto, at` |
| `spot`, `spot_used` | Spotlight player per team, and times each player was picked |
| `buzz`, `excluded` | Team holding the buzzer, and teams locked out |
| `sub`, `secret`, `wagers`, `judges` | Maps keyed by team index **as a string** |
| `turn`, `clues` | Position in turn order, and emoji clues shown |
| `results`, `history` | Score changes for display, and the full score log |
| `cards`, `wheel` | See sections 8 and 9 |
| `cue` | `{id, type, text, sound}`. A new ID triggers one-shot TV effects |
| `onstage` | Jessica's full-screen entrance is showing |

**Question key.** `key = epoch:r:i`. Every action must send the current key, or fail with "Question changed. Try again." Exempt: `reset, wipe, rename, announce, voice_status, pause, resume, adjust, replay, standings, draw_auto, stage`. This stops late taps from hitting the next question.

**Atomic actions.** Lock, tick, deep-copy the state, apply, then increment `rev` and save. On any exception restore the copy and re-raise.

**Tick.** Run before every action and view. It shows due emoji clues, ends expired timers, advances auto-reveal and lands the wheel. No background thread is needed because clients poll four times a second.

**Persistence.** Write to a temp file, chmod 0600, then rename over `show_state.json`. On load:
- a different theme, or an edited `theme.json` while in the lobby: start a new show but keep the people;
- otherwise restore it, turn auto-reveal off, and convert a running timer to paused.

**Randomness** uses a system-random source.

---

## 5. Show flow

```
lobby -> draw -> drawn -> intro -> ready -> (question phases) -> revealed -> ready | intro | finished
```

| Phase | Meaning | Main host controls |
|---|---|---|
| `lobby` | Edit teams | Begin show, Skip the reveal, Random teams |
| `draw` | Reveal players one by one | Reveal next, Auto-reveal / Pause, Show teams & phone codes, Back to lobby |
| `drawn` | TV shows QR codes | Start round one, Back to lobby |
| `intro` | Round title | Prepare first question |
| `ready` | Get ready; cards may be played | Open question, Pick different players, Skip |
| `open` | Accepting input | Lock now, Pause / Resume, Skip |
| `buzzed` | One team is answering | Correct, Wrong, Lock, Pause |
| `secret`, `secret_locked` | `family` mode, first stage | Lock, then open predictions |
| `wager`, `wager_locked` | Final, first stage | Lock, then reveal the question |
| `locked` | Judging | Grade, Score & reveal, Next team |
| `revealed` | Result shown | Continue, or Crown the champion |
| `finished` | Final standings | Reset |

- `begin` needs at least 2 players on every team. `quick: true` jumps to `drawn`.
- Leaving `drawn` for the lobby copies the real teams back into `plan`.
- The browser asks for confirmation before Reset, Back to lobby, Skip and Adjust. The server also requires `confirm: "RESET"`.
- "Start a new show" (`reset`) clears scores, teams and codes but **keeps the people who signed up**. Questions are read at server start, so editing them needs a restart. Rules, wheel and roast are read fresh on use.
- Skip awards nothing further, keeps penalties already applied, and returns cards played on that question.

### Timers
| Situation | Seconds |
|---|---|
| Question | its `seconds` |
| Answer after buzzing | 12 |
| Steal window after a wrong answer | 15 |
| Final wager | 25 |
| Host override (`timer` action) | 0 to 300; 0 is treated as 1 |

At zero, `open` and `buzzed` become `locked`, `secret` becomes `secret_locked`, and `wager` becomes `wager_locked`. If the clock ran out on a team that had buzzed, the host can still judge it. When every team has submitted, lock at once.

---

## 6. Question modes and scoring

Common fields: `mode, prompt, detail?, seconds, note?` (notes are host-only).

| Mode | Extra fields | Input | Scoring |
|---|---|---|---|
| `buzz` | `answer, points, penalty?, emojis?, prizes?` | Buzzer | Correct wins the current prize. Wrong loses `penalty`, default 50 |
| `audio` | as `buzz`, plus `sound` | Buzzer | As `buzz`. Opening it plays the sound on the TV; the host can replay |
| `crowd` | `board: [[answer, points], ...]` | Text | Host matches each answer to a board line, or "No match" for 0 |
| `estimate` | `number, unit` | Number | Closest 300, then 200, 100, 0 |
| `physical` | `unit, max?, turns?, timed?, count?, lists?` | Host enters result | Highest 300, then 200, 100, 0 |
| `vote` | `points` | Pick a player | Each team that voted for a top player scores `points` |
| `family` | `points` | Private text, then teammates predict it | Match scores `points`; host may override |
| `final` | `category, answer, aliases[]` | Wager, then text | Correct adds the wager, otherwise subtract it |

The starter theme does not use `family` and `audio`, but they must work. Every rule in `docs/THEMES.md` is enforced when the theme loads.

**Text matching:** lowercase, replace each run of characters outside `a-z0-9` with one space, trim, compare.

**Ranking:** standard competition ranking. Ties share a rank and the next rank is skipped (300, 300, 100). A team with no estimate gets 0.

**Input limits:** text is 1 to 220 characters. Numbers must be finite and from 0 to 1e12. Wagers are whole numbers from 0 to `max(0, score)`. Reject booleans where numbers are expected. The first submission is final.

### 6.1 Buzzer
- The first press the server receives wins. Then the 12-second clock runs.
- Correct: award `prize x card multiplier`, go to `revealed`.
- Wrong: apply the penalty and exclude that team. If any team is left, reopen for 15 seconds. Otherwise lock.
- Scores may go negative.
- The displayed change per team is the sum of all its buzzer results on that question.

### 6.2 Emoji clues
With `n` clues and `left` seconds on the clock:

`due = clamp(n + 1 - ceil(left * n / seconds), 1, n)`

- One clue shows at opening. The count never goes down, even if time is added.
- Clues stop while paused or while a team is answering.
- The prize is `prizes[clues - 1]`. On reveal, show all clues.

### 6.3 Votes
Top players are those with the most votes, and only if at least two teams agree. Joint top players all count. If no two teams agree, nobody scores. Only players marked as playing can receive votes. A team may vote for its own member.

### 6.4 Final
Hide the prompt until wagers are locked; show only the category. No wager counts as 0. No answer loses the wager. Compare with `answer` and `aliases`; the host may override. Tied leaders are joint champions.

### 6.5 One team at a time
For `physical` questions with `turns: true`:
- Order starts at team `i % teamCount` and wraps, so a different team starts each challenge.
- Each team gets the full `seconds`. The flow is Start, Stop the clock (or time out), save the result, Next team. Reveal is allowed only after the last team.
- `redo_turn` clears that team's result and restarts its clock.
- `timed`: the result is the elapsed time in whole seconds, saved automatically and capped at `max`.
- `count`: the host gets large -1 / +1 buttons, shown live on the TV. Each request carries the turn number, and stale ones are refused. Quick taps are added together while a request is in flight, up to 20 per request, and never dropped. Counts never go below 0.
- `lists[n]` belongs to the **n-th team to play**, not to team number n. Show only the current team's list, only on the host screen, labeled "Only for <team>'s actors".

### 6.6 Spotlight
In `physical` and `family` questions pick one random player per team, among those picked least often, so nobody repeats until all teammates have played. "Pick different players" undoes the current picks' counts and draws again.

---

## 7. People and teams

### 7.1 Theme rules
See `docs/THEMES.md` for the format. `{host}` and `{title}` are replaced in every file except `theme.json`, and capitalized at the start of a sentence. Accept a stray comma before `]` or `}`.

### 7.2 Sign-up
- Fields: first name (1 to 24 characters), family name (1 to 40), whole-number age (1 to 120), optional photo. `group` is `adult` from the theme's `adult_age` (18), otherwise `young`.
- First names must be unique, ignoring case. Suggest adding a last initial.
- The page lets the player drag and zoom the photo inside a circle, then sends a 640 x 640 JPEG. Re-encoding on the phone removes location data. The server accepts only JPEG data up to 2 MB and stores it under a random name, mode 0600.
- The server returns a private random `id`. The phone keeps it so the person can edit their details later. Never include it in a public view.
- One phone may sign up several people; keep the family name filled in for the next one.
- At most 60 people. The host can add, edit and remove people even while guest sign-up is closed.
- The TV lobby shows a QR code to `/signup` and each face as it arrives.
- Delete a photo file as soon as nobody uses it.

### 7.3 Dealing teams
Automatic team count is `clamp(floor((2n + 3) / 7), 2, 4)`, which gives about three or four people per team. The host may choose 2 to 6.

The dealer works in this order of importance:
1. **Always:** team sizes, adults and kids each differ by at most one between teams. Shuffle team order and people, deal the adults round-robin, and let the kids continue from the next team.
2. **As much as possible:** fewest pairs of relatives on one team. Compare family names ignoring case and extra spaces.
3. **Then:** smallest gap between team average ages. Treat a gap of 3 years or less as equal, which leaves room for luck.

Method: make 12 random deals (4 for more than 30 people). Improve each by swapping an adult with an adult or a kid with a kid while that lowers (2), or (3) without raising (2). Pick at random among the best results.

Deal again after each sign-up or removal, **until the host moves someone by hand**. After that keep the host's teams and put new people on the smallest team, preferring one without relatives. Random teams and a new team count hand control back to the dealer.

### 7.4 Editing by hand
- Tap a player, then a player on another team, to swap them. Or tap "Move <name> here". "Sitting out" is a bench.
- Allowed in `lobby`, `drawn`, `intro`, `ready` and `revealed`. Scores stay with the teams.
- After the lobby no team may be left empty. If a spotlight player leaves the team during `ready`, pick a replacement.
- Show the host each team's adults, kids and average age, and warn in red when relatives share a team.

### 7.5 Reveal
- Shuffle all (player, team) pairs. The server refuses a reveal within 2.2 seconds of the last one. Auto-reveal runs every 3 seconds.
- The TV spins faces for 1.65 seconds, slowing down, then lands with a slam and confetti in the team color. Hide the new player from the team lists until it lands.
- Never send the upcoming order to any client, including the host.

---

## 8. Power cards

Each team has `double`, `triple` and `sabotage`, once each per show.

- Play them only in `ready`, for that question only. None in the Final.
- Double and Triple multiply **winnings, never losses**. Only one of them per team per question. The card is used up even if the team wins nothing.
- Sabotage freezes one rival's buzzer for the whole question, steals included. Buzzer modes only, one per question across all teams, never on yourself.
- The host can play a card for a team, or take one back during `ready`.
- Phones ask for confirmation, and for a target with Sabotage. The TV shows a banner for each played card and small chips on every scorecard: available, in play or used.
- Cards never affect the wheel.

---

## 9. Bonus wheel

States: `offered -> spinning -> landed`. Available in `intro`, `ready` and `revealed`.

- The host picks a team or Random. That team's phone shows a big SPIN button; the host can also spin for them.
- The server picks the slice, uniformly, when the spin starts. It also picks a `jitter` from 0.2 to 0.8 so the pointer does not always stop mid-slice. The spin lasts 5.5 seconds.
- Clients animate to `360*7 - (index + jitter)*360/n` degrees with ease-out `1 - (1-x)^3.2`, from the server's start time. Finish 0.25 seconds early.

| Type | Effect |
|---|---|
| `points` | Add the points; may be negative |
| `steal` | Take up to N from the highest-scoring other team, random on ties, never below 0 |
| `gift` | Team picks a rival and gives up to N of its own points. Nothing happens if it has none |
| `card` | Return one used card that could still be useful later. Ask if there are several; award N points if there are none |
| `dare` | Show `detail`. The host clicks "They did it!" or "No points" |
| `again` | The host may offer another spin |

While the wheel is spinning or waiting for a choice, block `ready, open, next, skip, swap, move, respin`. Otherwise those actions close the wheel. Accept 4 to 12 slices, labels up to 18 characters.

---

## 10. Rematch opening

Optional `rematch: {champions, score, runner_up}` in `theme.json`, using team names. The TV lobby then announces the rematch and last time's winning team. That team wears a crown in place of its emoji on scorecards. The final screen says whether the crown was defended, shared or lost. Ignore it if that team is not playing.

---

## 11. What each role may see

Build every response from an allow-list for the role. Never send everything and hide it in the browser.

| Data | Public (TV, phones) | Host |
|---|---|---|
| Prompt and detail | `open`, `buzzed`, `locked`, `revealed`, `secret`, `secret_locked` | Always |
| Final prompt | After wagers lock | Always |
| Answer, board | `revealed` | Always |
| Submissions, secrets, wagers | `revealed`. Before that, only which teams have submitted | Always |
| Emoji clues | Only those shown so far | All, through the question |
| Turn results | Live | Live |
| Notes and actor lists | Never | Always |
| Team codes | `drawn` only | Always |
| Lobby plan | Never | Yes |
| Names, photos, who is playing | Always | Always |
| Family names, ages, private ids | Never | Always |
| Tokens, reveal order | Never | Never |

Phones also get `team`, `mySubmitted`, `mySecret` and `myWager`.

---

## 12. Browser app

### 12.1 Sync and rendering
- Poll `/api/state` 250 ms after each response. Ignore a lower `rev` in the same `epoch`.
- Keep a clock offset from `serverTime`. Redraw timers every 100 ms. Show `m:ss` above 90 seconds, otherwise `Ns`. Turn red and pulse at 10 seconds or less.
- Re-render only when `rev` or `epoch` changes. Because rendering replaces the HTML, preserve typed text, focus and cursor within the same question and phase, and clear them when either changes. Move the voice panel and the wheel into the new page instead of recreating them.
- Escape every dynamic string.
- Allow one action at a time per client. Show server errors in a status line. On network loss show "Connection interrupted. Reconnecting…" and keep polling.
- Play effects only when `cue.id` changes, and never replay old cues on first load.

### 12.2 TV
Header with timer, sound and full-screen buttons and, when she is on, Jessica's circle; a central stage; scorecards along the bottom (hidden in `lobby`, `draw` and `drawn`).
- Shrink the stage content in steps of 0.04, down to 0.4, until it fits. Nothing may overlap or scroll.
- Scores count up over 1.1 seconds. Confetti marks reveals, correct answers, cards, wheel wins and the finale.
- Sound needs one click on "Enable sound". Effects are synthesized with Web Audio, except the mystery sounds.
- The `drawn` screen shows each team's QR code and text code, replaced by "Phone connected" once joined.
- Announcements from the host appear as a banner until the next cue.
- Respect `prefers-reduced-motion`.

### 12.3 Host
Two columns, one on narrow screens.
- **Left:** current question with the private answer, notes, board, counter and actor list; controls; Players (lobby); Change players; Power cards; Bonus wheel; grading or manual entry.
- **Right:** Jessica's panel (only when she is on), the rules, invitation links with rename (before round one), and tools for adjusting points (±10000), announcements, starting a new show and deleting all players.
- Every phone action has a manual fallback here: buzz, submit, vote, card and spin.

### 12.4 Phone
Single column, 620 px at most, with large touch targets. The round buzzer uses the team color and reads BUZZ, YOU!, FROZEN or LOCKED. After submitting, show "Locked in". Joining from a QR link is automatic; otherwise type the code.

### 12.5 QR codes
The encoder in `static/qr.js` supports up to 78 bytes, which fits the team and sign-up links.

---

## 13. Jessica, the optional AI co-host

Everything in this section applies only when the server has a key. Otherwise hide her completely: no panel, portrait, name or stream. The public state carries `cohost: true` or `false`. A theme may replace her drawing with `cohost_photo` and `cohost_full_body`.

### 13.1 On screen
The photo is never altered; only the glow around it follows her voice.

| State | Label | Color |
|---|---|---|
| `speaking` | Speaking | Gold, scales with loudness |
| `listening` | Listening | Green |
| `thinking` | Thinking | Purple, pulsing |
| `on` | Say "Jessica" | Pale gold |
| `paused` | Paused | Blue |
| `micoff` | Silenced | Red, gray photo, crossed-out mic |
| `idle` | none | Neutral |

- The host page computes state and loudness every 40 ms and posts them to `/api/jessica`. The server relays them to the TV by server-sent events. After 3 seconds of silence, report `idle`.
- On the TV she is a corner circle. While she speaks she slides in as a large portrait beside the question, and leaves 2.5 seconds after she stops.
- **Entrance:** a full-screen overlay with her picture. A full-length one zooms from whole body to waist-up. It runs from its button, on "introduce yourself", or the first time she speaks in the lobby. It closes 1.5 seconds after she finishes, and whenever a question opens.

### 13.2 Connection
1. The host page creates a WebRTC offer with the microphone and a data channel named `oai-events`.
2. The server posts the offer as multipart (`sdp`, `session`) to `https://api.openai.com/v1/realtime/calls`, so the key never reaches the browser.
3. The session config, instructions and tool are in `server.py`. Turn detection must **not** create responses automatically: the client decides after transcription.

Environment overrides: `CLASH_REALTIME_MODEL` (default `gpt-realtime-2.1`), `CLASH_TRANSCRIBE_MODEL` (default `gpt-transcribe`), `CLASH_VOICE` (default `marin`). Voices offered: marin, coral, shimmer, sage. Check current OpenAI documentation for model names and API shape before building.

Disconnect after 55 minutes with a message to reconnect. Only one tab may hold her voice: the newest claims it through BroadcastChannel and the server, and the others go silent. Also disconnect if the game server stops answering for 6 seconds.

### 13.3 Listening
- **Talk (B key):** opens the mic for one utterance, 16 seconds at most. It interrupts her if she is speaking.
- **Hands-free:** asks for consent first, because all room audio is streamed. Respond only to "Jessica" (or "Jess", "Jesica"), or to a follow-up within 10 seconds. Drop filler words and echoes of her own last reply.
- "Stop", "quiet", "stand by" and similar put her on standby.
- **M key** or "Mic off" disconnects and stops the microphone.
- Typed requests work the same way. The keys do nothing while typing in a field.

### 13.4 Knowledge and permissions
- Each response gets fresh **public** state (fetched without the host token) and the official rules. She therefore never knows a hidden answer.
- Her only tool is `show_action`, limited to the list in `server.py`. She can never score, judge, adjust, skip, reset or play cards.
- Talk and typed requests may act at once. Hands-free requests need on-screen approval within 15 seconds, unless the host turned on direct control.
- Refuse the action if the question has changed since she was asked.

### 13.5 Buttons
- **Explain the rules:** the whole show before round one, otherwise the current round.
- **Roast the teams:** performs `roast.txt` with the mic off, so laughter cannot interrupt. Write your own text: a short, kind monologue with one paragraph per team and a warm ending.

---

## 14. Acceptance criteria

Automate at least the following.

**Rules**
- [ ] Two simultaneous buzzes produce exactly one winner. A wrong team cannot buzz again.
- [ ] Estimates tied for closest both score 300 and the next team scores 100.
- [ ] Emoji prizes run 300, 200, 100, freeze during an answer, and never go back up.
- [ ] Double and Triple multiply wins only, cannot be combined, and are refused in the Final.
- [ ] A sabotaged team cannot buzz or steal. A skipped question returns its cards.
- [ ] Votes: a majority, a 2-2 tie, no agreement and no votes all score correctly.
- [ ] A wager above the score is refused. A missing answer loses the wager.
- [ ] Every wheel type works, and the show cannot advance during a spin or an open choice.
- [ ] Turn order rotates, `timed` saves elapsed seconds, and late counter taps are refused.
- [ ] Spotlight never repeats a player before all teammates have played.
- [ ] Team sizes, adults and kids stay within one of each other for many mixes of people and team counts.
- [ ] Four families of four on four teams never share a team, even when the family name is typed differently. A family of six on three teams splits two, two, two.
- [ ] Average ages end within 3 years when that is possible. Sixty people are dealt in under 3 seconds.
- [ ] Hand-made teams survive a late sign-up and a removal.
- [ ] Bad sign-ups are refused: missing names, impossible ages, duplicates, files that are not JPEG, oversized photos, closed sign-up.
- [ ] A full show runs from lobby to finished, and scoring works with 2, 3, 4 and 6 teams.

**Privacy**
- [ ] No public response contains an answer, board, note, actor list, submission, wager, token or upcoming reveal before its time.
- [ ] Family names, ages and private ids never appear in a public response.
- [ ] Removing a person, replacing a photo and deleting everyone remove the files from disk.
- [ ] A team token cannot perform host actions.
- [ ] Voice is refused from any device but the host Mac.

**Robustness**
- [ ] Restarting mid-question restores the game with the timer paused.
- [ ] Editing or switching the theme keeps the people who signed up.
- [ ] Theme mistakes are caught at startup and name the round and question.
- [ ] With no key, no screen mentions Jessica and her endpoints return 404.
- [ ] A refused action leaves the state unchanged.
- [ ] Typing on a phone is not interrupted when another team submits.

**Browser rehearsal**
- [ ] Headless Chrome plays the full show with sign-up, a host, a TV and four phones, and there are no JavaScript errors and no overlap on the TV.

**By hand, before guests arrive:** real phones on the Wi-Fi, the actual TV, and live voice.

### Suggested build order
1. `roster.py` and `game.py` with unit tests.
2. `server.py` with auth, views and HTTP tests.
3. Sign-up, host, phone and TV screens with plain styling.
4. Final styling, reveal, wheel, confetti and sound.
5. Jessica: presence and portrait first, then voice.
6. Browser rehearsal.

---

## Exact content

Copy these from the repository when the result must look and sound the same.

| Content | File |
|---|---|
| Starter questions and answers (spoilers) | `themes/starter/questions.json` |
| Rules, wheel, teams, monologue | the other files in `themes/starter/` |
| Theme format and question fields | `docs/THEMES.md` |
| Styling; class names define the markup | `static/style.css` |
| Jessica's instructions, tool and session settings | `server.py` |
| Her prompts for each reply, entrance and roast | `static/voice.js` |
| Sounds | `make_sounds.py` |
| QR encoder | `static/qr.js` |
