# Quarter Turn

**Every wobbly table has a still spot. Put your phone on the table, rock it, and Quarter Turn tells you how to stop it.**

People fold a napkin, guess, and guess again. The floor is usually the problem, not the table. Quarter Turn measures the gap under the loose leg with the phone's gyroscope and gives three ways out:

- **Turn it.** How far, and which way. A square table on a floor without steps always stands somewhere within a quarter turn.
- **Fill the gap.** Which leg, and what to slide under it: "1 bank card and a sheet of paper folded twice".
- **Wind out the foot.** How many turns of the screw.

## What is in it

| Part | What it does |
| --- | --- |
| **Table** | A live 3D table on six kinds of floor. Push it, turn it, slide it. "Find the still spot" rocks, reads, turns and rocks again until it stands. "Show me how" walks through the idea in five short steps. Still lines, slow motion, and a tone you can tune the table by. Five table tops, and a glass, cup or bowl that each slosh at their own rate. |
| **Sculpt** | Push the floor into any shape and try to beat the table. You cannot, unless you find the one loophole. Floors travel in a link. |
| **Phone** | Five tools, each with a practice mode. **Measure** the gap and be guided through the turn. **Level** the top and get the turns for each screw foot. **Shake** compares a washing machine before and after. **Check** tests your phone with bank cards. **By hand** needs no sensor at all: say which corner moves, and be told how far to turn. Steps can be read aloud in nine languages. A laptop can follow the phone live. |
| **Room** | A whole café in 3D. Rock every table, learn the floor from the readings, make small moves, fill the last gaps. One busy hour of guests shows knocks and spills before and after. Prints a job sheet, 3D-printable foot pads (STL) and QR labels that let guests report a table. |
| **Blind turn** | A small daily game. The floor is covered and you have five rocks to find a still spot. The last seven days are kept on the device. |
| **Notes & Proofs** | The mathematics, the limits, and what testing changed. |
| **Bench test** | Every accuracy number, made again in your browser from any seed. |

Also: command palette (`Ctrl` or `⌘` `K`), keyboard control, light and dark, millimetres and inches, share links, picture and CSV export, the share sheet on phones, undo, offline use after the first visit.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm run dev
```

Open the address it prints. No keys, accounts or server are needed.

**No Node.js?** Open `standalone/quarter-turn.html` in a browser. It is the whole app in one file.

| Command | What it does |
| --- | --- |
| `npm run build` | Type check, then the finished site in `dist` |
| `npm run build:single` | The one-file version in `standalone` |
| `npm run preview` | Look at the finished site |
| `npm test` | Unit tests for the maths and the app logic |
| `npm run e2e` | Tests in a real browser. First: `npx playwright install chromium` and `npm run build` |
| `npm run bench` | Accuracy numbers in the terminal |

## Put it online

Phones only share motion with pages on **https**, so the phone part needs a published address.

**GitHub Pages.** Push this folder to a repository with a `main` branch. In *Settings, Pages*, set the source to *GitHub Actions*. The workflow in `.github/workflows/pages.yml` tests, builds and publishes, and it sets the Repo link in the footer.

**Without building.** Rename `standalone/quarter-turn.html` to `index.html` and drop it on any static host.

## Check it on a real table

The accuracy numbers come from simulated floors and a simulated phone. **Phone, Check** tests the real thing in about five minutes. It asks for none, one, two and three bank cards (0.76 mm each) under leg A, and shows how far each reading was off. "Save the readings" gives a CSV, "Copy the result" one sentence for a report. If your phone reads too much or too little, it can store a correction.

If the readings scatter, press closer to the corners and wait for each knock.

## How it is built

```
src/core      the maths: floors, rocking, phone model, reading, learning, planning. No page code.
src/state     live table, measuring session, rooms, settings, address
src/scene     3D table and 3D room (three.js), and the room plan (canvas)
src/link      encrypted link for phones and guests over MQTT, or between tabs without a network
src/ui        controls and pictures
src/views     one file per page
src/workers   the bench test, off the main thread
tests         unit tests, and end to end tests in tests/e2e
docs          what a hosted version would need
```

- **State is kept in separate places.** Saved rooms go through a small repository and TanStack Query, with changes shown at once and undone if saving fails. Anything worth sharing lives in the address. Settings live in Zustand. Everything read from storage, a link or the network passes a Zod schema first.
- **Heavy parts load late.** The 3D code arrives after the page can be used. Drawing stops when nothing moves, and the picture lowers its resolution by itself on slow machines.
- **To see the error states:** `?fail=load#/room`, `?fail=save#/room`, `#/bench?fail=bench`.

## Privacy

Nothing is uploaded. Rooms and settings stay on the device. The optional phone link and the guest labels use public MQTT relays, and messages are encrypted with a key that sits after the `#` in the address, which browsers never send to servers. To use your own relay, set `VITE_LINK_BROKERS` (see `.env.example`).

## Limits

It is a gauge for furniture. **Do not use it for ladders, scaffolds or anything people stand on.** The rest is in [NOTES.md](NOTES.md).

## Credits

React, Vite, TypeScript, three.js, Zod, Zustand, TanStack Query, uqr, Vitest and Playwright. Typefaces: Hepta Slab and Public Sans, SIL Open Font License (texts in `src/fonts`). Models, textures and sounds are generated by the code.

MIT License.
