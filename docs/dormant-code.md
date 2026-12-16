# Dormant code

## Spotify listening presence (server)

`server/music.ts`, the `/api/music/*` routes, `public/spotify-connected.html` and the room "now listening" presence in `src/protocol.ts` are not used by the app's pages today. Music in the app is the bundled lo-fi and classical recordings (`public/audio`).

- **Why it stays:** it is a connected subsystem (Spotify sign-in, room presence, about 900 lines of tests), and it does nothing without `SPOTIFY_CLIENT_ID`; the status endpoint reports that as the blocker. Removing it is a refactor with no change a student would see.
- **If you remove it:** delete `server/music.ts`, the `music` handler and `onListening` block in `server/app.ts`, the `/spotify-connected.html` and `/api/music/*` entries in the public-read list, `public/spotify-connected.html`, the `listening` field in `src/protocol.ts`, the Spotify provider in `src/musicPrefs.ts` (keep reading old saved values safely), and the matching tests (`music-*.test.ts`, `spotify-presence.test.ts`, `room-listening.test.ts`).
