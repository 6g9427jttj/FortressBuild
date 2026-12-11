# Running your own servers for "Play online"

By default the game uses the free PeerJS cloud server to introduce the two browsers.
It is shared and comes with no guarantee. You can replace it with your own.

There are two separate things:

| | What it does | Needed? |
|---|---|---|
| **PeerServer** | Lets the two browsers find each other. No game data passes through it. | Always |
| **STUN/TURN** (coturn) | Gets through home routers. TURN relays the game data when no direct connection is possible. | Only if you don't want the PeerJS defaults |

All settings are in [`js/net-config.js`](../js/net-config.js). After changing it, raise the
`?v=` number (see the README), or browsers may keep using the old file.

## A. Test on your own network

This needs no domain or certificate. The connection between the game and a PeerServer
on one computer is what the project was tested with; two separate devices were not.

1. Start the server: `npm run peer-server` (port 9000).
   On a system without IPv6, use `npm run peer-server -- --host 0.0.0.0`.
2. In `js/net-config.js` set:
   ```js
   export const SERVER = { host: location.hostname, port: 9000, path: '/', secure: false };
   ```
3. In a second terminal, serve the game: `npm start`.
4. Find your computer's address (for example `192.168.1.20`) and open
   `http://192.168.1.20:8000` on **both** devices. Don't use `localhost` on the host,
   or the QR code will point your friend at their own device.

Allow ports 8000 and 9000 in your computer's firewall if the other device cannot connect.

## B. A public server (for the GitHub Pages version)

*These steps follow the tools' documentation and have not been tested with this project.*

GitHub Pages uses HTTPS, so the browser only accepts a server that also uses HTTPS (`wss://`).
You need a machine with a public address and a domain name pointing to it.

1. Run PeerServer, reachable only from the machine itself:
   ```sh
   docker run -d --restart unless-stopped -p 127.0.0.1:9000:9000 peerjs/peerjs-server --port 9000 --proxied true
   ```
2. Put HTTPS in front of it. [Caddy](https://caddyserver.com/) gets the certificate by itself
   (ports 80 and 443 must be open):
   ```sh
   caddy reverse-proxy --from peer.example.com --to 127.0.0.1:9000
   ```
3. Check that `https://peer.example.com/` answers with a short JSON description.
4. In `js/net-config.js` set:
   ```js
   export const SERVER = { host: 'peer.example.com', port: 443, path: '/', secure: true };
   ```

## C. Your own relay (optional)

*Not tested with this project.*

Setting `ICE_SERVERS` **replaces** the PeerJS defaults, including their relays.
Install [coturn](https://github.com/coturn/coturn) and use a `turnserver.conf` like this:

```ini
listening-port=3478
realm=turn.example.com
fingerprint
lt-cred-mech
user=fortress:change-me
user-quota=12
total-quota=100
# do not let the relay be used to reach private networks
no-multicast-peers
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
```

Open port 3478 (TCP and UDP) and UDP 49152-65535. Behind a router or cloud NAT, also set
`external-ip=`. Then in `js/net-config.js`:

```js
export const ICE_SERVERS = [
  { urls: 'stun:turn.example.com:3478' },
  { urls: 'turn:turn.example.com:3478', username: 'fortress', credential: 'change-me' },
];
```

**This password is public**, because the game's code is public: anyone can read it and use
your relay. Keep the quotas, use a password used nowhere else, and watch the traffic.
A safer setup hands out short-lived passwords, which needs a small server of its own.

Some strict networks only allow port 443. Supporting those needs TURN over TLS
(`turns:`) with a certificate; see the coturn documentation.
