import { Test } from 'supertest';

/**
 * supertest serves the app with `listen(0)` (every interface) and then connects to 127.0.0.1.
 * On macOS another process may already listen on the same ephemeral port on 127.0.0.1 alone;
 * that more specific binding wins, so the request silently reaches the other process (seen as
 * a 404 with an empty body). Connecting over IPv6 loopback reaches the test server instead:
 * the other programs that grab random local ports listen on IPv4 loopback.
 */
type ServerAddress = (this: Test, app: unknown, path: string) => string;
const prototype = Test.prototype as unknown as { serverAddress: ServerAddress };
const serverAddress = prototype.serverAddress;
prototype.serverAddress = function serverAddressOverIpv6(app, path) {
  return serverAddress.call(this, app, path).replace('://127.0.0.1:', '://[::1]:');
};
