# Dark-Spot

This repository currently contains a lightweight Node.js bootstrap and a standalone WebRTC group-audio test page.

## Start the voice test

1. Install Node.js 18 or newer.
2. In this folder run `npm install`.
3. Run `npm start`.
4. Open `http://localhost:3000/voice.html` on the host computer, or open the same path through your existing HTTPS public tunnel on another device.
5. Use the same room code on each device and allow microphone access.

The signaling server limits each room to 6 connected clients. Audio is peer-to-peer WebRTC; STUN is used for connection discovery. Without a TURN relay, some mobile/carrier or restrictive networks may fail to connect. This is a standalone test page, not yet integrated into the full Dark-Spot chat UI or account/role system.

Health check: `/health`.
