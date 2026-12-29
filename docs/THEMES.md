# Making a theme

A theme is a folder in `themes/`. Start from a copy:

```sh
python3 server.py --new-theme space-night
```

After editing, run `python3 server.py --theme space-night --check`. It names the round and question of any mistake.

| File | What it holds | When changes apply |
|---|---|---|
| `theme.json` | Title, host, colors, teams | Restart, before the show begins |
| `questions.json` | Rounds and questions | Restart |
| `rules.json` | The rules shown to the host and read by Jessica | At once |
| `wheel.json` | Bonus wheel slices | Next spin |
| `roast.txt` | Jessica's opening monologue (optional) | At once |

In every file except `theme.json` you can write `{host}` and `{title}`.

## theme.json

```json
{
  "title": "Space Night",
  "tagline": "One small step for you. One giant crown.",
  "host": "Captain Robin",
  "place": "a treehouse in Oregon",
  "adult_age": 18,
  "colors": {"accent": "#8FDCFF", "background": "#05070F"},
  "teams": [
    {"name": "Comets", "emoji": "☄️", "color": "#64A8FF"},
    {"name": "Martians", "emoji": "👽", "color": "#55DBAC"}
  ]
}
```

- List 2 to 6 teams. The show uses the first ones it needs, so put favorites first. List at least 4 to allow automatic sizing.
- `place` is only used by Jessica.
- Optional: `"rematch": {"champions": "Comets", "score": 6400, "runner_up": "Martians"}` turns the opening into a rematch.
- Optional: `"cohost_photo": "portrait.png"` and `"cohost_full_body": "standing.png"` replace Jessica's drawing. Put the files in the theme folder, and only use pictures you have the right to use.

## questions.json

A list of rounds, played in order:

```json
[
  {
    "name": "Rocket Science",
    "intro": "First to buzz can answer.",
    "questions": [
      {"mode": "buzz", "prompt": "Which planet has the most famous rings?", "answer": "Saturn", "points": 200, "seconds": 25}
    ]
  }
]
```

Every question needs `mode`, `prompt` and `seconds`. `detail` is shown to everyone. `note` is only for the host.

| Mode | Extra fields | How it plays |
|---|---|---|
| `buzz` | `answer`, `points`, optional `penalty` (50) | First to buzz answers aloud; others may steal |
| `buzz` with clues | also `emojis` and `prizes`, same length | Clues appear one by one and the prize drops |
| `audio` | as `buzz`, plus `sound`: `sound-1.wav` to `sound-8.wav` | Guess the mystery sound |
| `crowd` | `board`: `[["Pizza", 300], ["Pasta", 200]]` | Teams type an answer; the host matches it |
| `estimate` | `number`, `unit` | Closest wins 300, then 200, 100 |
| `physical` | `unit`, optional `turns`, `timed`, `count`, `max`, `lists` | The host enters each result; highest wins |
| `vote` | `points` | Vote for a player; match the majority |
| `family` | `points` | One player answers in secret; teammates predict it |
| `final` | `category`, `answer`, `aliases` | Bet points, then answer. Best as the last question |

For `physical`:
- `"turns": true` plays one team at a time.
- Add `"timed": true` when lasting longest wins, or `"count": true` for a tap counter.
- `lists` holds private prompts, one list per turn. Give as many lists as the theme has teams.

The sounds, 1 to 8: a door knock, a bouncing ping-pong ball, keyboard typing, a ticking clock, a reversing truck, crickets, a telephone and a heartbeat.

## rules.json

`show`, `cards` and `wheel` are lists of sentences. `rounds` has one list per round, and each name must match `questions.json`. This text explains the game but does not change it.

## wheel.json

4 to 12 slices, all equally likely. Labels can be up to 18 characters. Types: `points` (may be negative), `steal`, `gift`, `card`, `dare` (with `detail`) and `again`.

## Writing a theme with an AI assistant

Give the assistant this file and a prompt like:

> Create `theme.json`, `questions.json`, `rules.json` and `wheel.json` for a pirate-themed show for 15 people aged 6 to 70. Keep the seven round types of the starter theme. Make every question suitable for all ages, and list the facts I should double-check.

Then run `--check`, and check the answers yourself.
