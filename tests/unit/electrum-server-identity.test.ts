import assert from 'assert';
import DefaultPreference from 'react-native-default-preference';

import * as BlueElectrum from '../../blue_modules/BlueElectrum';
import { GROUP_IO_BLUEWALLET } from '../../blue_modules/currency';
import {
  certificateValidTo,
  saveServerIdentity,
  ServerIdentityError,
  validationModes,
  verifyServerIdentity,
} from '../../blue_modules/electrumServerIdentity';

// real public keys of electrum1.bluewallet.io (EC) and bitcoin.lu.ke (RSA), the way each platform reports them
const ecBare = 'BF2jbOAl909ITPcjocraDtHId/6d48VATLRzUeZF7srKNfjqidSY8Ta8PgpeSBxvOkjzotQp2avQo530pMnlna0='; // iOS, nodejs
const ecSpki =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEXaNs4CX3T0hM9yOhytoO0ch3/p3jxUBMtHNR5kXuyso1+OqJ1JjxNrw+Cl5IHG86SPOi1CnZq9CjnfSkyeWdrQ=='; // android
const lukeBare =
  'MIIBCgKCAQEAtAsmZqxtPc9zd5ITHPyexu6P3ZXF+xLEyvlYUV9iirBgSRW2adB/CH57orjnzrlL/kdIKYjkVZ0aVbIzVDQ+uGFUUYsOozEOYINO6O2ZekPaj3Z+mXdlrH/DW+vQVzVp20goVcXDUcGBTaUDuqrmzrgXwDgWsoa4vtesS3gXj201xI+aUkzWcYgNg+060+PpnVYTTmRGWm5AFNh2Q3BqRlAfEHKdmumlhf+Gmq6OpJyBJrZOX0v7HEU3QYYwwgWSvdhUNqCUcZ7+JDeLg5jDIVrQvgfqo9bV5ATLpvWiTOoWn8zE9XhjISLwsywk7ECAx2ytGJBpwEEQyV4nIeyGPwIDAQAB'; // iOS
const lukeSpki = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A' + lukeBare; // android, nodejs

// self-signed certificates: one expires before 2050 (UTCTime), another after (GeneralizedTime)
const expires2031 =
  'MIIBbDCCARKgAwIBAgIUEt5z2COyZdBeNRyJhVyW8LX3iYowCgYIKoZIzj0EAwIwHDEaMBgGA1UEAwwRc2VsZnNpZ25lZC5zZXJ2ZXIwHhcNMjYxMjAxMTU0MDUyWhcNMzEwMTA5MTU0MDUyWjAcMRowGAYDVQQDDBFzZWxmc2lnbmVkLnNlcnZlcjBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABIja34N1T69ZSYVNFfakCX9PzDwocdfrdcHdrIfmoywHIpiK79BxFb4Bgey2e9QuET/A/nmlUqX/sYCPoQN7KYajMjAwMB0GA1UdDgQWBBT5tAVauZWbShz1+0q5YeHaTsjjdTAPBgNVHRMBAf8EBTADAQH/MAoGCCqGSM49BAMCA0gAMEUCIGzvWoJmWpDuDBFARRQm4ftMj+GiFPw6VQf3UaHhmg49AiEAxCRdcKF7fOh4R0rTvj3Rw0mNn/lJxjNdSRcZfngGMps=';
const expires2126 =
  'MIIBbjCCARSgAwIBAgIUA/EkfMzNTeB5pfSyy1ODI6zsen0wCgYIKoZIzj0EAwIwHDEaMBgGA1UEAwwRc2VsZnNpZ25lZC5zZXJ2ZXIwIBcNMjYxMjAxMTU0MDUyWhgPMjEyNjExMDcxNTQwNTJaMBwxGjAYBgNVBAMMEXNlbGZzaWduZWQuc2VydmVyMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE+U6ZRnpq1HvM7wbNydqu5rJI4AcrtKnhiwneMAGR98Sp2RYs2+uHKwkl+LbHVpiziCgTADrwRnt3X1IMnFLs9qMyMDAwHQYDVR0OBBYEFAOtQ7z9i55hpZk4gVkCtzspgQmqMA8GA1UdEwEB/wQFMAMBAf8wCgYIKoZIzj0EAwIDSAAwRQIhAM3ruOrZ9iZ2UiAI63lbpBt+lnnmFYnDZhIK+SQYxDTSAiAKsYoeGFDr3uPp+btC3e1VhXCDOBQRnrNIu1ccwPaxqQ==';

const mockHosts: string[] = [];
jest.mock('electrum-client', () =>
  jest.fn().mockImplementation((_net, _tls, _port, host) => {
    mockHosts.push(host);
    return { initElectrum: () => Promise.reject(new Error('no network in unit tests')), close: () => {} };
  }),
);

afterAll(() => BlueElectrum.forceDisconnect());

const clientWith = (pubkey?: string | Uint8Array, raw?: string) => ({
  conn: { getPeerCertificate: async () => (pubkey ? { pubkey, raw } : null) },
});
const noCertificate = clientWith(); // that's what iOS gives after regular validation

describe('electrum server identity', () => {
  it('servers that ship with the app are never trusted on first use', async () => {
    assert.deepStrictEqual(await validationModes('electrum2.bluewallet.io', 443), [true]);
    assert.deepStrictEqual(await validationModes('Electrum.ACINQ.co', 50002, true), [true]);
    assert.deepStrictEqual(await validationModes('bitcoin.lu.ke', 50002, true), [false]);

    await verifyServerIdentity(clientWith(lukeBare), 'bitcoin.lu.ke', 50002, false);
    await verifyServerIdentity(clientWith(lukeSpki), 'bitcoin.lu.ke', 50002, false);
    await assert.rejects(verifyServerIdentity(clientWith(ecBare), 'bitcoin.lu.ke', 50002, false, true), (e: ServerIdentityError) => {
      return e instanceof ServerIdentityError && !e.change; // nothing for the user to decide
    });
  });

  it('refuses when there is no peer key to compare', async () => {
    await assert.rejects(verifyServerIdentity(noCertificate, 'bitcoin.lu.ke', 50002, false));
    await assert.rejects(verifyServerIdentity(noCertificate, 'nokey.server', 50002, false, true));
  });

  it('remembers key of a self-signed server and notices when it changes', async () => {
    assert.deepStrictEqual(await validationModes('selfsigned.server', 50002), [true, false]);
    await verifyServerIdentity(clientWith(lukeSpki), 'selfsigned.server', 50002, false);
    assert.deepStrictEqual(await validationModes('selfsigned.server', 50002), [false]);

    // same key, whatever the encoding
    await verifyServerIdentity(clientWith(lukeBare), 'SelfSigned.server', 50002, false);
    await verifyServerIdentity(clientWith(Buffer.from(lukeSpki, 'base64')), 'selfsigned.server', 50002, false);

    // another port is another server
    await verifyServerIdentity(clientWith(ecSpki), 'selfsigned.server', 50003, false);

    let change: ServerIdentityError['change'];
    await assert.rejects(verifyServerIdentity(clientWith(ecSpki), 'selfsigned.server', 50002, false), (e: ServerIdentityError) => {
      change = e.change;
      return e instanceof ServerIdentityError;
    });
    assert.strictEqual(change?.host, 'selfsigned.server');
    assert.strictEqual(change?.port, 50002);
    assert.notStrictEqual(change?.savedPubkey, change?.newPubkey);

    // still refused until user says its fine
    await assert.rejects(verifyServerIdentity(clientWith(ecBare), 'selfsigned.server', 50002, false), ServerIdentityError);
    await saveServerIdentity(change!.host, change!.port, change!.newPubkey);
    await verifyServerIdentity(clientWith(ecBare), 'selfsigned.server', 50002, false);
    await assert.rejects(verifyServerIdentity(clientWith(lukeSpki), 'selfsigned.server', 50002, false), ServerIdentityError);
  });

  it('server with a valid certificate can not be swapped for a self-signed one', async () => {
    await verifyServerIdentity(noCertificate, 'valid.server', 50002, true);
    assert.deepStrictEqual(await validationModes('valid.server', 50002), [true]);
    assert.deepStrictEqual(await validationModes('valid.server', 50002, true), [true]); // not even by saving it in settings again

    // nor by an attempt that got its modes before that certificate was seen
    for (const userChoice of [false, true]) {
      await assert.rejects(verifyServerIdentity(clientWith(ecBare), 'valid.server', 50002, false, userChoice), (e: ServerIdentityError) => {
        return e instanceof ServerIdentityError && !e.change; // not for the user to decide
      });
    }
  });

  it('asks before trusting a self-signed server the user chose', async () => {
    const { change } = await verifyServerIdentity(clientWith(lukeSpki, expires2031), 'Chosen.server', 50002, false, true).catch(e => e);
    assert.deepStrictEqual(change, {
      host: 'chosen.server',
      port: 50002,
      savedPubkey: undefined,
      newPubkey: '8ade3b5af95c11aa2fad39f38fd256a3e00e1c8fc362ef95288b37f2ded23f3f',
      fingerprint: '9291434ba07906148e11540f57cd9c513abbd027c1192840c5869f5f027f3391', // openssl x509 -fingerprint -sha256
      validTo: Date.UTC(2031, 0, 9, 15, 40, 52) / 1000,
    });
    assert.deepStrictEqual(await validationModes('chosen.server', 50002), [true, false]); // nothing is remembered until user agrees

    await saveServerIdentity(change.host, change.port, change.newPubkey);
    await verifyServerIdentity(clientWith(lukeBare), 'chosen.server', 50002, false, true); // known key, nothing to ask

    // proper certificate now
    await verifyServerIdentity(noCertificate, 'chosen.server', 50002, true, true);
    assert.deepStrictEqual(await validationModes('chosen.server', 50002), [true]);
  });

  it('keeps every server when several are saved at once', async () => {
    await Promise.all([saveServerIdentity('one.server', 50002, 'aa'), saveServerIdentity('two.server', 50002, 'bb')]);
    assert.deepStrictEqual(await validationModes('one.server', 50002), [false]);
    assert.deepStrictEqual(await validationModes('two.server', 50002), [false]);
  });

  it('valid certificate is accepted even when it can not be remembered', async () => {
    jest.mocked(DefaultPreference.set).mockRejectedValueOnce(new Error('disk full'));
    await verifyServerIdentity(noCertificate, 'unsaved.server', 50002, true); // throwing would send connection to the mode without validation
    assert.deepStrictEqual(await validationModes('unsaved.server', 50002), [true, false]);
  });

  it.each(['null', '[]', 'true', '{'])('list of remembered servers that reads %s is an empty one', async garbage => {
    await DefaultPreference.setName(GROUP_IO_BLUEWALLET);
    await DefaultPreference.set('electrum_server_identities', garbage);
    assert.deepStrictEqual(await validationModes('garbage.server', 50002), [true, false]);
    await saveServerIdentity('garbage.server', 50002, 'aa');
    assert.deepStrictEqual(await validationModes('garbage.server', 50002), [false]);
    await DefaultPreference.clear('electrum_server_identities');
  });

  it('reads when certificate expires', () => {
    assert.strictEqual(certificateValidTo(Buffer.from(expires2031, 'base64')), Date.UTC(2031, 0, 9, 15, 40, 52) / 1000);
    assert.strictEqual(certificateValidTo(Buffer.from(expires2126, 'base64')), Date.UTC(2126, 10, 7, 15, 40, 52) / 1000);
    assert.strictEqual(certificateValidTo(Buffer.from(lukeBare, 'base64')), undefined); // not a certificate
    assert.strictEqual(certificateValidTo(), undefined);
  });

  it.each([
    ['mainnet.foundationdevices.com', 'mainnet-0.foundation.xyz'],
    ['Electrum3.BlueWallet.io', 'electrum2.bluewallet.io'],
  ])('preferred server saved as %s is moved to %s, the name its certificate is issued for', async (oldHost, newHost) => {
    mockHosts.length = 0;
    await DefaultPreference.setName(GROUP_IO_BLUEWALLET);
    await DefaultPreference.set(BlueElectrum.ELECTRUM_HOST, oldHost);
    await DefaultPreference.set(BlueElectrum.ELECTRUM_SSL_PORT, '50002');

    await BlueElectrum.ensureConnected();

    expect(mockHosts.length).toBeGreaterThan(0);
    expect(mockHosts.every(host => host === newHost)).toBe(true);
    expect(await DefaultPreference.get(BlueElectrum.ELECTRUM_HOST)).toBe(newHost);
    expect(await DefaultPreference.get(BlueElectrum.ELECTRUM_SSL_PORT)).toBe('50002');
  });
});
