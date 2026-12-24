import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { check, request, PERMISSIONS, RESULTS } from 'react-native-permissions';

const cameraPermission = Platform.OS === 'android' ? PERMISSIONS.ANDROID.CAMERA : PERMISSIONS.IOS.CAMERA;

async function isCameraAuthorizationStatusGranted() {
  return (await check(cameraPermission)) === RESULTS.GRANTED;
}

export function requestCameraAuthorization() {
  return request(cameraPermission);
}

export function useScannerCameraPermission() {
  const [granted, setGranted] = useState<boolean>();

  useFocusEffect(
    useCallback(() => {
      let active = true;
      let latestCheck = 0;
      const refresh = async () => {
        const checkID = ++latestCheck;
        const authorized = await isCameraAuthorizationStatusGranted().catch(() => false);
        if (active && checkID === latestCheck) setGranted(authorized);
      };

      refresh();
      const subscription = AppState.addEventListener('change', state => {
        if (state === 'active') refresh();
      });

      return () => {
        active = false;
        subscription.remove();
      };
    }, []),
  );

  return granted;
}
