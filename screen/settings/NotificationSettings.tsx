import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, TextInput, View, Pressable, AppState, Text } from 'react-native';
import { hasGmsSync } from 'react-native-device-info';
import {
  getPushToken,
  getStoredNotifications,
  isNotificationsEnabled,
  setLevels,
  resubscribeAllWallets,
  tryToObtainPermissions,
  cleanUserOptOutFlag,
  checkPermissions,
  checkNotificationPermissionStatus,
  enqueueTestPushNotification,
  setRedactNotifications,
  isNotificationsRedacted,
  getDefaultUri,
  getGroundControlURI,
  isGroundControlUriValid,
  setGroundControlURI,
  getUnifiedPushDistributors,
  getPushDelivery,
  setPushDelivery,
  NOTIFICATIONS_NO_AND_DONT_ASK_FLAG,
} from '../../blue_modules/notifications';
import presentAlert from '../../components/Alert';
import { BlueSpacing20 } from '../../components/BlueSpacing';
import { Button } from '../../components/Button';
import CopyToClipboardButton from '../../components/CopyToClipboardButton';
import { useTheme } from '../../components/themes';
import loc from '../../loc';
import { openSettings } from 'react-native-permissions';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  SettingsSection,
  SettingsListItem,
  SettingsScrollView,
  SettingsFootnote,
  settingsCardContent,
} from '../../components/SettingsSection';

const NotificationSettings: React.FC = () => {
  const [isLoading, setIsLoading] = useState(true);
  const [isNotificationsEnabledState, setNotificationsEnabledState] = useState<boolean | undefined>(undefined);
  const [isRedactedState, setRedactedState] = useState(false);

  const [URI, setURI] = useState('');
  const [distributors, setDistributors] = useState<{ id: string; name: string }[]>([]);
  const [delivery, setDelivery] = useState<string | null>(null);
  const [tokenInfo, setTokenInfo] = useState('<empty>');
  const [tapCount, setTapCount] = useState(0);
  const { colors } = useTheme();

  const handleTap = () => {
    setTapCount(prevCount => prevCount + 1);
  };

  const onSystemSettings = useCallback(() => {
    openSettings('notifications');
  }, []);

  const showNotificationPermissionAlert = useCallback(() => {
    presentAlert({
      title: loc.settings.notifications,
      message: loc.notifications.permission_denied_message,
      buttons: [
        {
          text: loc._.ok,
          style: 'cancel',
        },
        {
          text: loc.settings.header,
          onPress: onSystemSettings,
          style: 'default',
        },
      ],
    });
  }, [onSystemSettings]);

  const onNotificationsSwitch = useCallback(
    async (value: boolean) => {
      if (value) {
        const currentStatus = await checkNotificationPermissionStatus();
        if (currentStatus === 'blocked') {
          // If permissions are denied/blocked, show alert and reset the toggle
          showNotificationPermissionAlert();
          setNotificationsEnabledState(false);
          return;
        }
      }

      try {
        setNotificationsEnabledState(value);
        if (value) {
          await cleanUserOptOutFlag();
          const permissionsGranted = await tryToObtainPermissions();
          if (permissionsGranted) {
            await setLevels(true);
            // nothing was submitted while notifications were off: not the wallets added since, not a server chosen since
            await resubscribeAllWallets();
            await AsyncStorage.removeItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG);
          } else {
            showNotificationPermissionAlert();
            setNotificationsEnabledState(false);
          }
        } else {
          await setLevels(false);
          await AsyncStorage.setItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG, 'true');
          setNotificationsEnabledState(false);
        }
      } catch (error) {
        console.error(error);
        presentAlert({ message: (error as Error).message });
        // the server may have been told to send before the failure: the switch shows what it will do
        setNotificationsEnabledState(await isNotificationsEnabled());
      }
    },
    [showNotificationPermissionAlert, setNotificationsEnabledState],
  );

  const onRedactSwitch = useCallback(async (value: boolean) => {
    setRedactedState(value);
    try {
      await setRedactNotifications(value);
    } catch (error) {
      console.error(error);
      presentAlert({ message: (error as Error).message });
      setRedactedState(!value); // revert on failure
    }
  }, []);

  const updateNotificationStatus = async () => {
    try {
      const currentStatus = await checkNotificationPermissionStatus();
      const isEnabled = await isNotificationsEnabled();
      const isDisabledByUser = (await AsyncStorage.getItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG)) === 'true';

      if (!isDisabledByUser) {
        setNotificationsEnabledState(currentStatus === 'granted' && isEnabled);
      } else {
        setNotificationsEnabledState(false);
      }
    } catch (error) {
      console.log('Error updating notification status:', error);
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const isDisabledByUser = (await AsyncStorage.getItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG)) === 'true';

        if (isDisabledByUser) {
          console.debug('Notifications were disabled by the user. Skipping auto-activation.');
          setNotificationsEnabledState(false);
        } else {
          await updateNotificationStatus();
          setRedactedState(await isNotificationsRedacted());
        }

        setDistributors(await getUnifiedPushDistributors());
        setDelivery(await getPushDelivery());

        const savedURI = await getGroundControlURI();
        setURI(savedURI === getDefaultUri() ? '' : savedURI);

        setTokenInfo(
          'token: ' +
            JSON.stringify(await getPushToken()) +
            ' permissions: ' +
            JSON.stringify(await checkPermissions()) +
            ' stored notifications: ' +
            JSON.stringify(await getStoredNotifications()),
        );
      } catch (e) {
        console.error(e);
        presentAlert({ message: (e as Error).message });
      } finally {
        setIsLoading(false);
      }
    })();

    const appStateListener = AppState.addEventListener('change', nextAppState => {
      if (nextAppState === 'active') {
        setTimeout(async () => {
          const isDisabledByUser = (await AsyncStorage.getItem(NOTIFICATIONS_NO_AND_DONT_ASK_FLAG)) === 'true';
          if (!isDisabledByUser) {
            updateNotificationStatus();
          }
        }, 300);
      }
    });

    return () => {
      appStateListener.remove();
    };
  }, []);

  const enqueueTestPush = useCallback(async () => {
    setIsLoading(true);
    try {
      await enqueueTestPushNotification();
    } catch (error) {
      console.error('Error enqueueing test push:', error);
      presentAlert({ message: (error as Error).message });
    } finally {
      setIsLoading(false);
    }
  }, []);

  const onDeliveryChange = async (distributor: string | null) => {
    if (distributor === delivery) return;
    setIsLoading(true);
    try {
      await setPushDelivery(distributor);
      setDelivery(distributor);
      if (!(await tryToObtainPermissions())) showNotificationPermissionAlert();
      await updateNotificationStatus();
    } catch (error) {
      console.error('Error changing push delivery:', error);
      presentAlert({ message: (error as Error).message });
      // a distributor that answered stays chosen even when the server did not take it: the next launch tries again
      setDelivery(await getPushDelivery());
    } finally {
      setIsLoading(false);
    }
  };

  const saveURI = useCallback(async () => {
    setIsLoading(true);
    try {
      if (URI.trim() && !(await isGroundControlUriValid(URI.trim().replace(/\/+$/, '')))) {
        presentAlert({ message: loc.settings.not_a_valid_uri });
        return;
      }
      await setGroundControlURI(URI);
      presentAlert({ message: loc.settings.saved });
    } catch (error) {
      console.error('Error saving GroundControl URI:', error);
      presentAlert({ message: (error as Error).message });
    } finally {
      setIsLoading(false);
    }
  }, [URI]);

  return (
    <SettingsScrollView>
      <SettingsSection>
        <SettingsListItem
          title={loc.settings.notifications}
          subtitle={loc.notifications.notifications_subtitle}
          switch={{
            value: isNotificationsEnabledState || false,
            onValueChange: onNotificationsSwitch,
            disabled: isLoading,
          }}
          isLoading={isNotificationsEnabledState === undefined}
          switchTestID="NotificationsSwitch"
          bottomDivider={!!isNotificationsEnabledState}
        />
        {isNotificationsEnabledState && (
          <SettingsListItem
            title={loc.notifications.redact_notifications}
            subtitle={loc.notifications.redact_notifications_subtitle}
            switch={{
              value: isRedactedState,
              onValueChange: onRedactSwitch,
              disabled: isLoading,
            }}
            bottomDivider={false}
          />
        )}
        <Pressable onPress={handleTap} style={settingsCardContent}>
          <SettingsFootnote>{loc.settings.push_notifications_explanation}</SettingsFootnote>
        </Pressable>
      </SettingsSection>

      {tapCount >= 10 && (
        <SettingsSection>
          <View style={settingsCardContent}>
            <Text style={[styles.centered, { color: colors.foregroundColor }]} onPress={handleTap}>
              ♪ Ground Control to Major Tom ♪
            </Text>
            <Text style={[styles.centered, { color: colors.foregroundColor }]} onPress={handleTap}>
              ♪ Commencing countdown, engines on ♪
            </Text>

            <View>
              <CopyToClipboardButton stringToCopy={tokenInfo} displayText={tokenInfo} />
            </View>

            <BlueSpacing20 />
            <Button onPress={enqueueTestPush} title="Enqueue test push notification" disabled={isLoading} />
          </View>
        </SettingsSection>
      )}

      {(distributors.length > 0 || delivery) && (
        <SettingsSection title={loc.notifications.delivery}>
          {/* Google delivers only where its own services are; Huawei's do not count */}
          {hasGmsSync() && (
            <SettingsListItem
              title={loc.notifications.delivery_google}
              checkmark={!delivery}
              onPress={() => onDeliveryChange(null)}
              disabled={isLoading}
              bottomDivider
            />
          )}
          {distributors.map(app => (
            <SettingsListItem
              key={app.id}
              testID={`UnifiedPush-${app.id}`}
              title={loc.formatString(loc.notifications.delivery_unifiedpush, { app: app.name })}
              checkmark={delivery === app.id}
              onPress={() => onDeliveryChange(app.id)}
              disabled={isLoading}
              bottomDivider
            />
          ))}
          <View style={settingsCardContent}>
            <SettingsFootnote>{loc.notifications.delivery_explanation}</SettingsFootnote>
          </View>
        </SettingsSection>
      )}

      <SettingsSection>
        <View style={settingsCardContent}>
          <SettingsFootnote>{loc.settings.groundcontrol_explanation}</SettingsFootnote>
          <BlueSpacing20 />
          <TextInput
            testID="GroundControlURIInput"
            placeholder={getDefaultUri()}
            value={URI}
            onChangeText={setURI}
            numberOfLines={1}
            style={[
              styles.uri,
              { borderColor: colors.formBorder, backgroundColor: colors.inputBackgroundColor, color: colors.foregroundColor },
            ]}
            placeholderTextColor={colors.alternativeTextColor}
            editable={!isLoading}
            textContentType="URL"
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            underlineColorAndroid="transparent"
          />
          <BlueSpacing20 />
          <Button testID="GroundControlURISave" onPress={saveURI} title={loc.settings.save} disabled={isLoading} />
        </View>
      </SettingsSection>

      <SettingsSection>
        <SettingsListItem title={loc.settings.privacy_system_settings} onPress={onSystemSettings} chevron bottomDivider={false} />
      </SettingsSection>
    </SettingsScrollView>
  );
};

export default NotificationSettings;

const styles = StyleSheet.create({
  centered: {
    textAlign: 'center',
    marginVertical: 4,
  },
  uri: {
    borderWidth: 1,
    borderRadius: 4,
    minHeight: 44,
    paddingHorizontal: 8,
  },
});
