package io.bluewallet.bluewallet;

import android.view.KeyEvent;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

@RunWith(AndroidJUnit4.class)
public class WalletMenuActionTest {
    private static final int CTRL = KeyEvent.META_CTRL_ON;
    private static final int ALT = KeyEvent.META_ALT_ON;
    private static final int SHIFT = KeyEvent.META_SHIFT_ON;

    private static KeyEvent key(int code, int modifiers) {
        return new KeyEvent(0, 0, KeyEvent.ACTION_DOWN, code, 0, modifiers);
    }

    @Test
    public void transactionCommandsUseAppleEquivalentModifiers() {
        assertTrue(WalletMenuAction.COPY_TRANSACTION_HEX.matches(key(KeyEvent.KEYCODE_C, CTRL | ALT | SHIFT)));
        assertTrue(WalletMenuAction.BUMP_FEE_RBF.matches(key(KeyEvent.KEYCODE_U, CTRL | ALT)));
        assertTrue(WalletMenuAction.BUMP_FEE_CPFP.matches(key(KeyEvent.KEYCODE_U, CTRL | ALT | SHIFT)));
        assertTrue(WalletMenuAction.CANCEL_TRANSACTION.matches(key(KeyEvent.KEYCODE_K, CTRL | ALT)));
        assertTrue(WalletMenuAction.OPEN_TRANSACTION_IN_EXPLORER.matches(key(KeyEvent.KEYCODE_E, CTRL | ALT)));
        assertTrue(WalletMenuAction.EDIT_TRANSACTION_NOTE.matches(key(KeyEvent.KEYCODE_N, CTRL | ALT)));
        assertTrue(WalletMenuAction.TOGGLE_BLOCK_DETAILS.matches(key(KeyEvent.KEYCODE_B, CTRL | ALT)));
        assertTrue(WalletMenuAction.TOGGLE_ADVANCED_DETAILS.matches(key(KeyEvent.KEYCODE_A, CTRL | ALT)));
        assertFalse(WalletMenuAction.BUMP_FEE_RBF.matches(key(KeyEvent.KEYCODE_U, CTRL | ALT | SHIFT)));
        assertFalse(WalletMenuAction.COPY_TRANSACTION_HEX.matches(key(KeyEvent.KEYCODE_C, CTRL | SHIFT)));
    }

    @Test
    public void globalShortcutsDoNotConflict() {
        KeyEvent manage = key(KeyEvent.KEYCODE_M, CTRL | SHIFT);
        KeyEvent address = key(KeyEvent.KEYCODE_I, CTRL | SHIFT);
        assertTrue(WalletMenuAction.MANAGE_WALLETS.matches(manage));
        assertFalse(WalletMenuAction.IS_IT_MY_ADDRESS.matches(manage));
        assertTrue(WalletMenuAction.IS_IT_MY_ADDRESS.matches(address));
        assertFalse(WalletMenuAction.IMPORT_WALLET.matches(address));
    }
}
