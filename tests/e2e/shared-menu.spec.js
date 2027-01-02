import {
  goBack,
  helperCreateWallet,
  tapAndTapAgainIfElementIsNotVisible,
  tapHeaderMenuItem,
  waitForId,
  waitForKeyboardToClose,
} from "./helperz";
import { execFileSync } from "child_process";
import path from "path";

const androidShortcut = (...keys) => {
  const adb = process.env.ANDROID_HOME
    ? path.join(process.env.ANDROID_HOME, "platform-tools", "adb")
    : "adb";
  execFileSync(adb, [
    "-s",
    device.id,
    "shell",
    "input",
    "keycombination",
    ...keys,
  ]);
};

describe("Shared send menu", () => {
  beforeAll(async () => {
    await device.clearKeychain();
    await device.launchApp({
      delete: true,
      permissions: { notifications: "YES" },
    });
    await waitForId("WalletsList");
    await helperCreateWallet("Menu test wallet");
  });

  it("opens the address tool with its Android hardware shortcut", async () => {
    if (device.getPlatform() !== "android") return;
    androidShortcut("KEYCODE_CTRL_LEFT", "KEYCODE_SHIFT_LEFT", "KEYCODE_I");
    await waitForId("CheckAddress");
    await goBack();
    await waitForId("WalletsList");
  });

  it("adds and removes a recipient using the shared menu on either platform", async () => {
    await tapAndTapAgainIfElementIsNotVisible("Menu test wallet", "SendButton");
    await element(by.id("SendButton")).tap();
    await waitForId("AddressInput");
    // The add command requires the first recipient to be complete.
    await element(by.id("AddressInput")).replaceText(
      "bc1qnapskphjnwzw2w3dk4anpxntunc77v6qrua0f7",
    );
    await element(by.id("BitcoinAmountInput")).replaceText("0.0001\n");
    await waitForKeyboardToClose();

    await tapHeaderMenuItem("Add Recipient", { actionId: "AddRecipient" });
    await waitForId("Transaction1");

    // Remove Recipient is only present once the list has multiple recipients.
    await tapHeaderMenuItem("Remove Recipient", {
      actionId: "RemoveRecipient",
    });
    await waitFor(element(by.id("Transaction1")))
      .not.toExist()
      .withTimeout(15_000);

    // Reopening the menu exercises the updated definition and handler again.
    await tapHeaderMenuItem("Add Recipient", { actionId: "AddRecipient" });
    await waitForId("Transaction1");
  });

  it("dispatches Android hardware shortcuts to the active screen", async () => {
    if (device.getPlatform() !== "android") return;
    const shortcut = (key) =>
      androidShortcut("KEYCODE_CTRL_LEFT", "KEYCODE_ALT_LEFT", key);

    shortcut("KEYCODE_R");
    await waitFor(element(by.id("Transaction1")))
      .not.toExist()
      .withTimeout(15_000);
    shortcut("KEYCODE_A");
    await waitForId("Transaction1");
  });

  it("opens the native Android command menu with Ctrl+M", async () => {
    if (device.getPlatform() !== "android") return;
    androidShortcut("KEYCODE_CTRL_LEFT", "KEYCODE_M");
    await waitFor(element(by.text("Tools"))).toBeVisible().withTimeout(15_000);
    await element(by.text("Tools")).tap();
    await waitFor(element(by.text("Is it my address?")))
      .toBeVisible()
      .withTimeout(15_000);
    await element(by.text("Is it my address?")).tap();
    await waitForId("CheckAddress");
  });
});
