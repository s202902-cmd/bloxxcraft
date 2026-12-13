# Bloxxcraft

A browser voxel sandbox with shared multiplayer worlds over WebSockets.

## Run locally

```sh
npm install
npm start
```

Open `http://localhost:4173` in a browser. To play together on a local network,
share the host machine's LAN address on port `4173`.

## Deploy for a public link

This app needs a Node.js host that supports WebSockets; static hosting such as
GitHub Pages is not sufficient. To deploy free on Render:

1. Create a new **Web Service** from this repository in Render.
2. Keep the included `render.yaml` settings (Node, `npm install`, `npm start`).
3. Deploy, then share the `https://<service-name>.onrender.com` address.

The free service may sleep when idle and take a short time to wake up. A custom
`.com` domain requires owning or purchasing that domain and connecting it to the
host.
