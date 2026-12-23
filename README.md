# Dayplanet

A day planner that answers one question first: **what do I do now?**

It runs on your own computer, keeps everything in one file you own, and draws your day as a glowing 3D ring under a sky that follows the real time.

[![A short tour: the day opens as a ring, a task is added, an overfull day is fixed, and everything gets done](docs/tour.webp)](docs/tour.mp4)

*[Watch the whole tour](docs/tour.mp4) (34 seconds, no sound). It shows the demo, with an invented person called Robin. It was recorded in slow motion and played back at normal speed, and it skips the time between the first finished task and the last.*

**[Try it in your browser](https://abhinavverma0907.github.io/dayplanet/)**, with nothing to install. Your changes stay in that tab.

## Run it

You need Python 3.9 or newer. There is nothing to install.

```sh
git clone https://github.com/abhinavverma0907/dayplanet
cd dayplanet
python3 dayplanet.py --demo     # an invented day to play with; nothing is kept
python3 dayplanet.py            # your own planner
```

It opens at <http://127.0.0.1:8790>. The first time, it asks for your name, when your day ends, and your categories.

## What it does

- **One box to add things.** Type `OS lab tomorrow 5pm 90m` and see at once what it understood: the area, the day and the time.
- **Start and Done.** The current task is in large type with two buttons. Start runs a focus timer and remembers how long things really take.
- **Rescue my day.** When there is more work than time, it proposes a plan that fits, gives a reason for every change, and waits for your approval.
- **Nothing gets lost.** Unfinished tasks move to the next day. When one keeps slipping, it asks you to split, shorten, reschedule or drop it.
- **Goals with a pace.** Each goal shows where you should be today, and can put its open steps into free time.
- **An evening review** that takes about a minute and drafts tomorrow.
- **A thought for today**, from Marcus Aurelius to Emily Dickinson, copied from public-domain books.
- **Codeforces, if you use it.** Enter a handle and contests appear in your plan, and solved problems tick themselves.

Every change can be undone. There is no AI in it: the planning is plain rules that you can read in [`app/core.js`](app/core.js).

| | |
|---|---|
| ![Home](docs/home.jpg) | ![Goals](docs/goals.jpg) |
| ![Month](docs/month.jpg) | ![Insights](docs/insights.jpg) |
| ![Day](docs/day.jpg) | |

## Your data

- It is one JSON file, `~/.dayplanet/data.json`, readable only by you. A copy is kept for each day you make changes, in `~/.dayplanet/backups`.
- The server listens on `127.0.0.1` only, and refuses requests from other websites.
- No account, no tracking, no fonts or scripts from other servers. It goes online only for Codeforces, and only if you enter a handle.
- You can edit the file while the planner is open. It notices, and merges your edit with its own.

## Effects

Settings has **Cinematic**, **Balanced** and **Off**. Quality drops by itself when the picture falls below 50 frames per second, and drawing stops while the tab is hidden. It respects your system's reduced-motion setting. Without WebGL 2 you get a flat dial with the same information.

## Keyboard

`Ctrl K` or `/` opens search and commands. `1` to `5` switch screens, `N` adds a task, `T` opens today, `F` starts the focus timer, and the arrow keys change the day. `Ctrl Z` undoes the last change while its message is showing.

## Options

```
--data DIR      where your data is kept (default: ~/.dayplanet)
--files DIR     let tasks link to files in this folder as /files/...; off unless you set it
--port N        default 8790
--no-browser    do not open the browser
```

<details>
<summary>Start it with your computer (Linux, systemd)</summary>

Save this as `~/.config/systemd/user/dayplanet.service`, with the path to your copy:

```ini
[Unit]
Description=Dayplanet

[Service]
ExecStart=/usr/bin/python3 %h/dayplanet/dayplanet.py --no-browser
Restart=on-failure

[Install]
WantedBy=default.target
```

Then run `systemctl --user enable --now dayplanet`.
</details>

## How it is built

Plain JavaScript, CSS and the Python standard library. There is no build step: edit a file and reload.

| Where | What |
|---|---|
| `dayplanet.py` | the server: serves `app/`, saves the data |
| `web/` | the browser demo: `python3 web/build.py` puts it in `_site/` |
| `app/core.js` | the planning rules, with no page code, so they can be tested alone |
| `app/app.js` and the other scripts | the screens |
| `app/scene/` | the sky, the ring and the particles, with Three.js |
| `demo.py` | the invented person used by `--demo` |

Tests: `node --test tests/*.test.js` and `python3 tests/test_server.py`.

It has been tested in Chrome on Linux. Reports from other browsers and systems are welcome.

## Licence

[MIT](LICENSE). Bundled fonts, Three.js and the passages are listed in [THIRD_PARTY.md](THIRD_PARTY.md).
