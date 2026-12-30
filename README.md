# The Greatest Clash

A family game show you run from one computer, with a TV as the stage and phones as buzzers. Seven rounds, power cards, a bonus wheel, and teams that mix the families.

- **No installs.** Python 3.9+ and a browser. No packages, no accounts, no internet needed.
- **Players sign up on their phones** with a name, family name, age and photo.
- **Teams are dealt at random**, balanced by age and mixed across families.
- **Bring your own theme**: title, colors, teams, rounds, questions and wheel.
- **Jessica, an AI co-host with a voice, is optional.** Without a key she is switched off completely.

## Try it in a minute

```sh
python3 server.py --demo
```

This opens the host screen with 16 made-up players. Nothing is saved. Press Enter when asked for an API key.

## Run a real show

1. Connect the computer and every phone to the same trusted Wi-Fi.
2. Double-click **Start.command** on a Mac, or run `python3 server.py --host-name "Your Name"`.
3. At the API key question, press **Enter** to play without Jessica.
4. On the host screen, click **Open TV display** and move that window to the TV. Click **Enable sound** and **Full screen**.
5. Everyone scans the code on the TV to sign up. One phone can sign up several people. If you are hosting, do not sign yourself up.
6. Click **🎲 Random teams** until you like the mix. You can still swap people by hand.
7. Click **Begin show**. After the reveal, one phone per team scans its team code. That phone is the team's buzzer.

Keep the Terminal window open during the show. The private host link it prints also works on your phone. Do not share it: it shows the answers.

## Make it your own

```sh
python3 server.py --new-theme space-night
python3 server.py --theme space-night --check
python3 server.py --theme space-night
```

Edit the files in `themes/space-night/`. See [docs/THEMES.md](docs/THEMES.md). The starter questions and answers are in this repository, so write your own if your guests might look.

## How teams are made

In this order of importance:

1. Team sizes, adults and kids each differ by at most one between teams.
2. As few relatives as possible share a team.
3. Average ages are as close as possible.

Every click of **🎲 Random teams** gives a new mix within those rules.

### How many teams

Teams are added automatically as people sign up:

| Players | Teams |
|---|---|
| Up to 8 | 2 |
| 9 to 12 | 3 |
| 13 or more | 4 |

- **Choose the number yourself** with the **Teams** menu in the lobby, from 2 to 6. Each team needs at least 2 players.
- **Names, emojis and colors** come from the `teams` list in `theme.json`, in order from the top. To change a name for one show, use **Rename** on the host screen before round one, once everyone has signed up.
- **Until the show begins**, everyone is dealt again after each sign-up. The TV keeps the teams secret until the reveal.
- **If you move someone by hand**, the dealing stops and new people join the smallest team. Click **🎲 Random teams** to start it again.

## Rounds

| Round | How it works |
|---|---|
| Emoji Movies | Buzz in. The prize drops as clues appear |
| Think Like the Crowd | Guess the most popular answer |
| The Impossible Estimate | Closest number wins |
| 60-Second Madness | Physical challenges, one team at a time |
| Most Likely To | Vote for a player; match the majority |
| World News Rewind | Buzz in. Wrong answers cost points |
| The Final Gamble | Bet your points on one last question |

Two more question types, mystery sounds and Know Your Teammate, are ready to use in your own theme.

## Privacy

- Names, ages, family names and photos are saved only in the `data/` folder on the host's computer. Git ignores that folder.
- Family names and ages are shown only to the host. First names and photos appear on the TV and phones.
- Photos are cropped and re-encoded on the phone, which removes location data.
- **Delete all players & photos** on the host screen erases everyone. Otherwise people stay signed up for the next show.
- With Jessica on, the microphone audio (while enabled), players' first names and the visible game state go to OpenAI. Ask everyone first, especially parents.
- The server uses plain HTTP and is meant for a private home network. Never expose it to the internet.

## Jessica, the optional co-host

She needs an [OpenAI API key](https://platform.openai.com/api-keys) with Realtime access, Chrome on the host computer, and paid API credit. Enter the key at startup or set `OPENAI_API_KEY`. It is kept in memory only. `--no-ai` skips the question.

She can explain the rules, comment on the game and press some show buttons when you ask. She never sees hidden answers and cannot score. The game never depends on her.

## Options

| Option | Use |
|---|---|
| `--theme NAME` | Choose a theme |
| `--new-theme NAME` | Copy the starter theme |
| `--check` | Check the theme files, then stop |
| `--host-name NAME` | Your name on screen |
| `--demo` | 16 made-up players, nothing saved |
| `--no-ai` | Do not ask about Jessica |
| `--no-save` | Keep nothing on disk; photos are off |
| `--data FOLDER` | Where to keep players and the saved show |
| `--port N`, `--lan-ip IP`, `--no-browser` | Network and startup |

## If phones cannot connect

- Check that they use the same Wi-Fi. Guest networks often block devices from seeing each other.
- Allow incoming connections for Python if the computer asks.
- If the address on the TV is wrong, restart with `--lan-ip` and the computer's Wi-Fi address.
- Every phone action also has a button on the host screen.

## License

Free for noncommercial use under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). You may use, change and share it for family nights, hobby projects, schools and charities. You may not sell it or use it commercially. Keep the license and its copyright notice with any copy.

## For developers

[spec.md](spec.md) describes the whole system in enough detail to rebuild it.

```sh
python3 -m unittest discover -s tests   # rules, privacy, sign-up, balancing, HTTP
node tests/browser_rehearsal.mjs        # full show in headless Chrome, Node 22+
```

Set `CHROME` to the browser's path if you are not on a Mac. Real phones, a real TV and live voice need a rehearsal by hand.
