import { CommonActions, useNavigation, RouteProp, useIsFocused, useRoute } from '@react-navigation/native';
import { secretInputProps, secretTextStyle } from '../../helpers/secretsOnScreen';
import * as bitcoin from 'bitcoinjs-lib';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import Base43 from '../../blue_modules/base43';
import * as fs from '../../blue_modules/fs';
import { BlueURDecoder, decodeUR, extractSingleWorkload } from '../../blue_modules/ur';
import BlueText from '../../components/BlueText';
import { openPrivacyDesktopSettings } from '../../class/camera';
import Button from '../../components/Button';
import presentAlert from '../../components/Alert';
import { useTheme } from '../../components/themes';
import { useScannerCameraPermission } from '../../hooks/useScannerCameraPermission';
import loc from '../../loc';
import CameraScreen from '../../components/CameraScreen';
import type { OnReadCodeData } from 'react-native-camera-kit-no-google/dist/CameraProps';
import SafeArea from '../../components/SafeArea';
import { DetailViewStackParamList } from '../../navigation/DetailViewStackParamList';
import { completeScanQRCode, scannerDidMount, scannerRemoved } from '../../hooks/useScanQRCode';
import { BlueSpacing40 } from '../../components/BlueSpacing';
import { BlueLoading } from '../../components/BlueLoading.tsx';
import { hexToUint8Array, uint8ArrayToBase64, uint8ArrayToString } from '../../blue_modules/uint8array-extras/index.js';
import { errorMessage } from '../../helpers/errorMessage';

type RouteProps = RouteProp<DetailViewStackParamList, 'ScanQRCode'>;

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  openSettingsContainer: {
    justifyContent: 'center',
    alignContent: 'center',
    alignItems: 'center',
    height: '100%',
  },
  backdoorButton: {
    width: 60,
    height: 60,
    backgroundColor: 'rgba(0,0,0,0.01)',
    position: 'absolute',
    top: 60,
    left: '50%',
    transform: [{ translateX: -30 }],
  },
  backdoorInputWrapper: { position: 'absolute', left: '5%', top: '10%', width: '90%', height: '70%', backgroundColor: 'white' },
  progressWrapper: { position: 'absolute', alignSelf: 'center', alignItems: 'center', top: '50%', padding: 8, borderRadius: 8 },
  backdoorInput: {
    height: '50%',
    marginTop: 5,
    marginHorizontal: 20,
    borderWidth: 1,
    borderRadius: 4,
    textAlignVertical: 'top',
  },
});

const ScanQRCode = () => {
  const [isLoading, setIsLoading] = useState(false);
  const navigation = useNavigation();
  const route = useRoute<RouteProps>();
  const { requestId, showFileImportButton } = route.params;
  const decoder = useRef<BlueURDecoder | undefined>(undefined);
  const animatedQRCodeData = useRef<Record<string, string>>({});
  const stopped = useRef(false);
  const scannerMounted = useRef(false);
  const picking = useRef(false);
  const [isClosing, setIsClosing] = useState(false);
  const [backdoorText, setBackdoorText] = useState('');

  const stopReading = useCallback(() => {
    stopped.current = true;
    decoder.current = undefined;
    animatedQRCodeData.current = {};
  }, []);

  const clearScanner = useCallback(() => {
    stopReading();
    setBackdoorText('');
    setIsClosing(true);
  }, [stopReading]);

  const close = useCallback(() => {
    if (stopped.current) return;
    const stack = navigation.getState();
    if (!stack?.routes.some(candidate => candidate.key === route.key)) return;
    clearScanner();
    navigation.dispatch({ ...CommonActions.goBack(), source: route.key, target: stack.key });
  }, [clearScanner, navigation, route.key]);

  useEffect(() => {
    stopped.current = false;
    scannerMounted.current = true;
    if (!scannerDidMount(requestId, close)) close();
    const unsubscribe = navigation.addListener('beforeRemove', clearScanner);
    return () => {
      unsubscribe();
      stopReading();
      scannerMounted.current = false;
      // Allow an immediate effect remount before settling an unmounted scanner.
      Promise.resolve().then(() => {
        if (!scannerMounted.current) scannerRemoved(requestId);
      });
    };
  }, [clearScanner, close, navigation, requestId, stopReading]);

  const finish = (data: string, isBBQR = false) => {
    if (completeScanQRCode(requestId, data, isBBQR)) close();
  };
  const { colors } = useTheme();
  const isFocused = useIsFocused();
  const [backdoorPressed, setBackdoorPressed] = useState(0);
  const [urTotal, setUrTotal] = useState(0);
  const [urHave, setUrHave] = useState(0);
  const [backdoorVisible, setBackdoorVisible] = useState(false);
  const cameraStatusGranted = useScannerCameraPermission();
  const stylesHook = StyleSheet.create({
    openSettingsContainer: {
      backgroundColor: colors.brandingColor,
    },
    progressWrapper: { backgroundColor: colors.brandingColor, borderColor: colors.foregroundColor, borderWidth: 4 },
    backdoorInput: {
      borderColor: colors.formBorder,
      borderBottomColor: colors.formBorder,
      backgroundColor: colors.inputBackgroundColor,
      color: colors.foregroundColor,
    },
  });

  const _onReadUniformResourceV2 = (part: string) => {
    if (!decoder.current) decoder.current = new BlueURDecoder();
    try {
      decoder.current.receivePart(part);
      if (decoder.current.isComplete()) {
        const data = decoder.current.toString();
        const isBBQR = Object.keys(decoder.current.bbqrParts).length > 0;
        decoder.current = undefined; // nullify for future use (?)
        finish(data, isBBQR);
      } else {
        setUrTotal(100);
        setUrHave(Math.floor(decoder.current.estimatedPercentComplete() * 100));
      }
    } catch (error) {
      console.log('Invalid animated qr code fragment: ' + errorMessage(error) + ' (continuing scanning)');
      decoder.current = undefined;
    }
  };

  /**
   *
   * @deprecated remove when we get rid of URv1 support
   */
  const _onReadUniformResource = (ur: string) => {
    try {
      const [index, total] = extractSingleWorkload(ur);
      animatedQRCodeData.current[index + 'of' + total] = ur;
      const fragments = Object.values(animatedQRCodeData.current);
      setUrTotal(total);
      setUrHave(fragments.length);
      if (fragments.length === total) {
        const payload = decodeUR(fragments);
        // lets look inside that data
        let data: string;
        if (uint8ArrayToString(hexToUint8Array(String(payload))).startsWith('psbt')) {
          // its a psbt, and whoever requested it expects it encoded in base64
          data = uint8ArrayToBase64(hexToUint8Array(String(payload)));
        } else {
          // its something else. probably plain text is expected
          data = uint8ArrayToString(hexToUint8Array(String(payload)));
        }
        finish(data);
      }
    } catch (error) {
      console.log('Invalid animated qr code fragment: ' + errorMessage(error) + ' (continuing scanning)');
    }
  };

  const onBarCodeRead = (ret: { data: string }) => {
    if (!ret.data || stopped.current || !navigation.isFocused()) return;
    if (ret.data.toUpperCase().startsWith('UR:CRYPTO-ACCOUNT')) {
      return _onReadUniformResourceV2(ret.data);
    }

    if (ret.data.toUpperCase().startsWith('UR:CRYPTO-PSBT')) {
      return _onReadUniformResourceV2(ret.data);
    }

    if (ret.data.toUpperCase().startsWith('UR:CRYPTO-OUTPUT')) {
      return _onReadUniformResourceV2(ret.data);
    }

    if (ret.data.toUpperCase().startsWith('UR:CRYPTO-HDKEY')) {
      return _onReadUniformResourceV2(ret.data);
    }

    if (ret.data.toUpperCase().startsWith('UR:CRYPTO-MULTI-ACCOUNTS')) {
      return _onReadUniformResourceV2(ret.data);
    }

    if (ret.data.toUpperCase().startsWith('B$')) {
      return _onReadUniformResourceV2(ret.data);
    }

    if (ret.data.toUpperCase().startsWith('UR:BYTES')) {
      const splitted = ret.data.split('/');
      if (splitted.length === 3 && splitted[1].includes('-')) {
        return _onReadUniformResourceV2(ret.data);
      }
    }

    if (ret.data.toUpperCase().startsWith('UR')) {
      return _onReadUniformResource(ret.data);
    }

    // is it base43? stupid electrum desktop
    let data = ret.data;
    try {
      const hex = Base43.decode(ret.data);
      bitcoin.Psbt.fromHex(hex); // if it doesnt throw - all good
      data = uint8ArrayToBase64(hexToUint8Array(hex));
    } catch {}
    finish(data);
  };

  const readFromPicker = async (pick: () => Promise<string | false | undefined>) => {
    if (stopped.current || picking.current) return;
    picking.current = true;
    setIsLoading(true);
    try {
      const data = await pick();
      if (data) onBarCodeRead({ data });
    } catch (error) {
      if (!stopped.current && navigation.isFocused()) presentAlert({ message: errorMessage(error) });
    } finally {
      picking.current = false;
      if (!stopped.current) setIsLoading(false);
    }
  };

  const showFilePicker = () => readFromPicker(async () => (await fs.showFilePickerAndReadFile()).data);
  const onShowImagePickerButtonPress = () => readFromPicker(fs.showImagePickerAndReadImage);

  const handleReadCode = (event: OnReadCodeData) => {
    if (!picking.current) onBarCodeRead({ data: event?.nativeEvent?.codeStringValue });
  };

  const handleBackdoorOkPress = () => {
    setBackdoorVisible(false);
    setBackdoorText('');
    if (backdoorText) onBarCodeRead({ data: backdoorText });
  };

  // this is an invisible backdoor button on bottom left screen corner
  // tapping it 10 times fires prompt dialog asking for a string thats gona be passed to onBarCodeRead.
  // this allows to mock and test QR scanning in e2e tests
  const handleInvisibleBackdoorPress = async () => {
    setBackdoorPressed(backdoorPressed + 1);
    if (backdoorPressed < 5) return;
    setBackdoorPressed(0);
    setBackdoorVisible(true);
  };

  const render = isClosing ? null : isLoading ? (
    <BlueLoading />
  ) : (
    <View>
      {cameraStatusGranted === false ? (
        <View style={[styles.openSettingsContainer, stylesHook.openSettingsContainer]}>
          <BlueText>{loc.send.permission_camera_message}</BlueText>
          <BlueSpacing40 />
          <Button title={loc.send.open_settings} onPress={openPrivacyDesktopSettings} />
          <BlueSpacing40 />
          {showFileImportButton && <Button title={loc.wallets.import_file} onPress={showFilePicker} />}
          <BlueSpacing40 />
          <Button title={loc.wallets.list_long_choose} onPress={onShowImagePickerButtonPress} />
          <BlueSpacing40 />
          <Button title={loc._.cancel} onPress={close} />
        </View>
      ) : isFocused && cameraStatusGranted ? (
        <CameraScreen
          onReadCode={handleReadCode}
          showFilePickerButton={showFileImportButton}
          showImagePickerButton={true}
          onFilePickerButtonPress={showFilePicker}
          onImagePickerButtonPress={onShowImagePickerButtonPress}
          onCancelButtonPress={close}
        />
      ) : null}
      {urTotal > 0 && (
        <View style={[styles.progressWrapper, stylesHook.progressWrapper]} testID="UrProgressBar">
          <BlueText>{loc.wallets.please_continue_scanning}</BlueText>
          <BlueText>
            {urHave} / {urTotal}
          </BlueText>
        </View>
      )}
      {backdoorVisible && (
        <View style={styles.backdoorInputWrapper}>
          <BlueText>Provide QR code contents manually:</BlueText>
          <TextInput
            testID="scanQrBackdoorInput"
            multiline
            underlineColorAndroid="transparent"
            style={[styles.backdoorInput, stylesHook.backdoorInput, secretTextStyle()]}
            {...secretInputProps()}
            autoCorrect={false}
            autoCapitalize="none"
            spellCheck={false}
            selectTextOnFocus={false}
            keyboardType={Platform.OS === 'android' ? 'visible-password' : 'default'}
            value={backdoorText}
            // iOS smart punctuation turns straight quotes into curly ones, which breaks JSON payloads
            onChangeText={text => setBackdoorText(text.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'"))}
          />
          <Button title="OK" testID="scanQrBackdoorOkButton" onPress={handleBackdoorOkPress} />
        </View>
      )}
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={loc._.qr_custom_input_button}
        testID="ScanQrBackdoorButton"
        style={styles.backdoorButton}
        onPress={handleInvisibleBackdoorPress}
      />
    </View>
  );

  return <SafeArea style={styles.root}>{render}</SafeArea>;
};

export default ScanQRCode;
