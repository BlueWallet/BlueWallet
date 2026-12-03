import loc from '../loc';

export type ScreenMenuAction =
  | 'reloadTransactions'
  | 'send'
  | 'receive'
  | 'walletDetails'
  | 'copyAddress'
  | 'copyTransactionId'
  | 'addElectrumServer'
  | 'resetElectrumSettings'
  | 'toggleSuggestedElectrumServers'
  | 'toggleElectrumConnection'
  | 'copyConnectedElectrumServer'
  | 'removeFavoriteElectrumServer'
  | 'focusElectrumHost'
  | 'focusElectrumPort'
  | 'saveElectrumServer'
  | 'accelerateTransaction'
  | 'add_recipient'
  | 'remove_recipient'
  | 'remove_all_recipients'
  | 'send_max'
  | 'allow_rbf'
  | 'import_transaction'
  | 'import_transaction_qr'
  | 'import_transaction_multisig'
  | 'co_sign_transaction'
  | 'sign_psbt'
  | 'insert_contact'
  | 'coin_control'
  | 'editWalletName'
  | 'showAddresses'
  | 'showXpub'
  | 'signVerify'
  | 'importWalletNotes'
  | 'exportWalletBackup'
  | 'exportAccountingCsv'
  | 'exportBip329Backup'
  | 'deleteWallet';
export type MenuAction =
  | ScreenMenuAction
  | 'settings'
  | 'isItMyAddress'
  | 'broadcastTransaction'
  | 'generateWord'
  | 'addWallet'
  | 'importWallet'
  | 'openFile'
  | 'manageWallets'
  | 'backToWallets'
  | 'keyboardShortcuts';
export type MenuActionHandlers = Partial<Record<ScreenMenuAction, () => void>>;
export type MenuActionState = { disabled?: boolean; checked?: boolean };
export type MenuActionStates = Partial<Record<ScreenMenuAction, MenuActionState>>;

export type MenuActionTitles = Record<
  | MenuAction
  | 'exportHistory'
  | 'tools'
  | 'openRecent'
  | 'noRecent'
  | 'unlockRecent'
  | 'electrumServerMenu'
  | 'electrumConnectionMenu'
  | 'electrumViewMenu'
  | 'electrumFavoriteMenu'
  | 'electrumInputMenu',
  string
>;

const sendDetailsActionAliases: Readonly<Record<string, ScreenMenuAction>> = {
  AddRecipient: 'add_recipient',
  RemoveRecipient: 'remove_recipient',
  RemoveAllRecipients: 'remove_all_recipients',
};

const screenActions: Record<string, readonly ScreenMenuAction[]> = {
  WalletsList: ['reloadTransactions'],
  WalletTransactions: ['reloadTransactions', 'send', 'receive', 'walletDetails'],
  ReceiveDetails: ['copyAddress'],
  TransactionStatus: ['copyTransactionId', 'accelerateTransaction'],
  ElectrumSettings: [
    'addElectrumServer',
    'resetElectrumSettings',
    'toggleSuggestedElectrumServers',
    'toggleElectrumConnection',
    'copyConnectedElectrumServer',
    'removeFavoriteElectrumServer',
  ],
  AddElectrumServer: ['saveElectrumServer', 'focusElectrumHost', 'focusElectrumPort'],
  SendDetails: [
    'add_recipient',
    'remove_recipient',
    'remove_all_recipients',
    'send_max',
    'allow_rbf',
    'import_transaction',
    'import_transaction_qr',
    'import_transaction_multisig',
    'co_sign_transaction',
    'sign_psbt',
    'insert_contact',
    'coin_control',
  ],
  WalletDetails: [
    'editWalletName',
    'showAddresses',
    'showXpub',
    'signVerify',
    'coin_control',
    'importWalletNotes',
    'exportWalletBackup',
    'exportAccountingCsv',
    'exportBip329Backup',
    'deleteWallet',
  ],
};
const walletDetailScreens = new Set(['WalletTransactions', 'WalletDetails', 'TransactionStatus', 'ReceiveDetails', 'WalletAddresses']);

export function availableMenuActions(screen: string | undefined, registered: readonly ScreenMenuAction[], unlocked: boolean): MenuAction[] {
  if (!unlocked || !screen || screen === 'UnlockWithScreen') return [];
  const actions: MenuAction[] = [
    'settings',
    'manageWallets',
    'isItMyAddress',
    'broadcastTransaction',
    'generateWord',
    'keyboardShortcuts',
    'openFile',
  ];
  if (screen === 'WalletsList' || screen === 'WalletTransactions') actions.push('addWallet', 'importWallet');
  if (walletDetailScreens.has(screen)) actions.push('backToWallets');
  actions.push(...(screenActions[screen] ?? []).filter(action => registered.includes(action)));
  return actions;
}

export function nativeSendDetailsAction(actionId: string): ScreenMenuAction | undefined {
  const nativeAction = sendDetailsActionAliases[actionId] ?? actionId;
  return screenActions.SendDetails.includes(nativeAction as ScreenMenuAction) ? (nativeAction as ScreenMenuAction) : undefined;
}

// Keep these shortcuts aligned with AppDelegate and WalletMenuAction.
export const menuShortcuts: readonly { title: string; key: string; where: string; platform?: 'ios' | 'android' }[] = [
  { title: 'Open…', key: 'O', where: 'Anywhere after unlocking' },
  { title: 'Add Wallet', key: 'Shift+A', where: 'Wallet overview and transactions' },
  { title: 'Import Wallet', key: 'I', where: 'Wallet overview and transactions' },
  { title: 'Manage Wallets…', key: 'Shift+M', where: 'Anywhere after unlocking', platform: 'ios' },
  { title: 'Reload Transactions', key: 'R', where: 'Wallet overview and transactions' },
  { title: 'Send…', key: 'Shift+S', where: 'Transactions, when this wallet supports sending' },
  { title: 'Receive…', key: 'Shift+R', where: 'Transactions, when this wallet supports receiving' },
  { title: 'Wallet Details…', key: 'D', where: 'Transactions' },
  { title: 'Copy Address', key: 'Shift+C', where: 'Receive screen, when an address is displayed' },
  { title: 'Copy Transaction ID', key: 'Shift+C', where: 'Transaction details, when an ID is available' },
  { title: 'Speed Up', key: 'Shift+U', where: 'Transaction details, when external acceleration is available' },
  { title: 'Back to Wallets', key: 'Shift+W', where: 'Wallet detail screens' },
  { title: 'Add Electrum Server…', key: 'N', where: 'Electrum settings' },
  { title: 'Confirm Electrum Server', key: 'Return', where: 'Add Electrum Server' },
  { title: 'Focus Server Address', key: 'Option+1', where: 'Add Electrum Server', platform: 'ios' },
  { title: 'Focus Server Port', key: 'Option+2', where: 'Add Electrum Server', platform: 'ios' },
  { title: 'Enable Connection', key: 'Shift+O', where: 'Electrum settings', platform: 'ios' },
  { title: 'Copy Connected Server', key: 'Shift+C', where: 'Electrum settings, when connected', platform: 'ios' },
  { title: 'Toggle Suggested Servers', key: 'Shift+E', where: 'Electrum settings' },
  { title: 'Reset Electrum Settings…', key: 'Option+R', where: 'Electrum settings' },
  { title: 'Is it my address?', key: 'Shift+I', where: 'Anywhere after unlocking' },
  { title: 'Broadcast Transaction', key: 'Shift+B', where: 'Anywhere after unlocking' },
  { title: 'Seed final word', key: 'Option+G', where: 'Anywhere after unlocking' },
  { title: 'Add Recipient', key: 'Alt+A', where: 'Send details' },
  { title: 'Remove Recipient', key: 'Alt+R', where: 'Send details' },
  { title: 'Remove All Recipients', key: 'Alt+Shift+R', where: 'Send details' },
  { title: 'Use Full Balance', key: 'Alt+M', where: 'Send details' },
  { title: 'Allow Fee Bump', key: 'Alt+B', where: 'Send details' },
  { title: 'Import Transaction', key: 'Alt+I', where: 'Send details' },
  { title: 'Import Transaction (QR)', key: 'Alt+Q', where: 'Send details' },
  { title: 'Import Multisig Transaction', key: 'Alt+Shift+I', where: 'Send details' },
  { title: 'Co-sign Transaction', key: 'Alt+C', where: 'Send details' },
  { title: 'Sign a Transaction', key: 'Alt+S', where: 'Send details' },
  { title: 'Insert Contact', key: 'Alt+P', where: 'Send details' },
  { title: 'Coin Control', key: 'Alt+O', where: 'Send details' },
  { title: 'Edit Wallet Name', key: 'Alt+N', where: 'Wallet details' },
  { title: 'Show Addresses', key: 'Alt+A', where: 'Wallet details, for HD wallets' },
  { title: 'Show Extended Public Key', key: 'Alt+X', where: 'Wallet details, when available' },
  { title: 'Sign/Verify Message', key: 'Alt+V', where: 'Wallet details, when available' },
  { title: 'Coin Control', key: 'Alt+O', where: 'Wallet details, when coins are available' },
  { title: 'Import Wallet Notes', key: 'Alt+I', where: 'On-chain wallet details with transaction history' },
  { title: 'Export Wallet Backup', key: 'Alt+E', where: 'Wallet details' },
  { title: 'Export Accounting CSV', key: 'Alt+Shift+C', where: 'Wallet details with transaction history' },
  {
    get title() {
      return loc.wallets.details_export_bip329_shortcut;
    },
    key: 'Alt+Shift+B',
    get where() {
      return loc.wallets.details_export_bip329_availability;
    },
  },
  { title: 'Settings', key: ',', where: 'Anywhere after unlocking' },
  { title: 'Keyboard Shortcuts…', key: '/', where: 'Anywhere after unlocking' },
] as const;
