# Smart Board

A whiteboard for teaching that runs in the browser. Write on it, bring in a PDF, work on it together, and step through real code while the board draws what the program is doing.

![A binary search being stepped through on the board](docs/screenshot.jpg)

**[Try it in your browser](https://karthik-258-code.github.io/smart-board/)**. The demo has everything except live rooms, which need the server below.

## Start it

You need Node.js 22.18 or newer.

```sh
npm install
npm run build
npm start
```

Open http://localhost:8787, then **Boards** and **Sample lesson** for a quick tour. Other people on the same network can join through the QR code under **Share**.

## What it does

- **Writing:** pressure-sensitive pens, highlighter, two erasers, laser pointer, palm rejection, pinch to zoom, and an option that tidies hand-drawn shapes.
- **Objects:** shapes, arrows that stay joined, text, sticky notes, pictures, stamps, function graphs and questions with hints. Everything can be moved, resized, turned, grouped, locked and undone.
- **Pages:** as many as you like, on a white, cream, black or green board with dots, squares, lines or music staves. PDFs become pages you can write on.
- **Programs:** 16 ready examples, or your own code in a small subset of JavaScript. Step forwards and backwards and watch arrays, lists, trees, graphs, maps and function calls change.
- **Data structures:** arrays, tables, stacks, queues, linked lists, trees, heaps, graphs, hash maps and tries, typed as plain text.
- **Class tools:** timer and stopwatch, name picker, spotlight, cover, ruler, protractor, screen recording, and drawing a page again stroke by stroke.
- **Together:** live rooms with cursors. The host can pause editing or bring everyone to the same place.
- **Taking it with you:** links with the board inside, board files, PNG, SVG and PDF.

Press `?` in the app for all the keys.

## Good to know

- Boards are kept in your browser, not on a server. Save a board file if you need a backup.
- Anybody with a room link can join and edit. The server holds a room in memory only and forgets it once it is empty.
- The code runs in its own interpreter, which cannot reach the page or the network. It stops after 3,000 steps.
- Screen recording needs `https` or `localhost`.
- It does not turn handwriting into text.

## Put it online

`npm start` serves both the app and the live rooms, so any host that runs Node will do. Set `PORT` if the host asks for one. Behind a proxy that changes the `Host` header, list the public address in `ALLOWED_ORIGINS`, for example `https://board.example.com`.

On a static host such as GitHub Pages, the `dist` folder works without live rooms. The demo is published that way after every push to `main`.

## Work on it

```sh
npm run dev      # the app, reloading as you edit
npm start        # in a second terminal, for live rooms
npm run check    # lint, tests and build
```

| Folder | What is in it |
| --- | --- |
| `src/model` | The board document, undo, geometry, checking of outside data |
| `src/canvas` | Pointer input and the drawing surface |
| `src/draw` | How each object looks, on screen and in exports |
| `src/lang` | The interpreter and the example programs |
| `src/io` | Saving, links, files, pictures and PDFs |
| `src/sync`, `server` | Live rooms |
| `src/ui` | Tray, panels and class tools |
