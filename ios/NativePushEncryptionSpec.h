#import <React/RCTBridgeModule.h>

@protocol NativePushEncryptionSpec <RCTBridgeModule>
- (void)getKey:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject;
@end
