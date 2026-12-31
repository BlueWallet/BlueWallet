import * as bitcoin from 'bitcoinjs-lib';
import { HandOffActivityType } from '../components/types';
import { publicHandoffData } from '../helpers/publicHandoffData';

export function handoffActivityToURL(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  const activity = value as {
    activityType?: string;
    userInfo?: Record<string, unknown>;
  };
  const info = activity.userInfo;
  if (!info || typeof info !== 'object') return null;
  const fields: Record<string, string> = {};
  let path: string;
  if (activity.activityType === HandOffActivityType.ReceiveOnchain && info.view === 'addressHistory' && typeof info.address === 'string') {
    try {
      bitcoin.address.toOutputScript(info.address);
    } catch (_) {
      return null;
    }
    path = 'address';
    fields.address = info.address;
  } else if (activity.activityType === HandOffActivityType.ReceiveOnchain && typeof info.address === 'string' && info.address) {
    path = 'receive';
    fields.fromContinuity = 'true';
    for (const key of ['address', 'walletID', 'customAmount', 'customLabel', 'customUnit', 'bip21encoded']) {
      if (typeof info[key] === 'string' && info[key]) fields[key] = info[key] as string;
    }
    if (fields.bip21encoded) fields.isCustom = 'true';
  } else if (activity.activityType === HandOffActivityType.Xpub && typeof info.xpub === 'string' && info.xpub) {
    path = 'xpub';
    const publicData = publicHandoffData(info.xpub);
    if (!publicData) return null;
    fields.xpub = publicData;
    for (const key of ['masterFingerprint', 'derivationPath', 'scriptType']) {
      if (typeof info[key] === 'string' && info[key]) fields[key] = info[key] as string;
    }
  } else if (
    (activity.activityType === HandOffActivityType.Transaction || activity.activityType === HandOffActivityType.ViewInBlockExplorer) &&
    typeof info.hash === 'string' &&
    /^[a-fA-F0-9]{64}$/.test(info.hash) &&
    typeof info.walletID === 'string' &&
    info.walletID
  ) {
    path = 'transaction';
    fields.fromContinuity = 'true';
    fields.hash = info.hash;
    fields.walletID = info.walletID;
    if (activity.activityType === HandOffActivityType.ViewInBlockExplorer) fields.openExplorer = 'true';
  } else return null;
  const query = Object.entries(fields)
    .map(([key, val]) => `${encodeURIComponent(key)}=${encodeURIComponent(val)}`)
    .join('&');
  const url = `bluewallet-handoff://handoff/${path}?${query}`;
  // Android caps handoff extras at 50 KB; leave room for the bundle overhead.
  return url.length <= 40_000 ? url : null;
}
