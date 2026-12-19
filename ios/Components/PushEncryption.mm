#import <React/RCTBridgeModule.h>
#import "NativePushEncryptionSpec.h"

@interface RCT_EXTERN_REMAP_MODULE(PushEncryption, PushEncryptionModule, NSObject<NativePushEncryptionSpec>)
RCT_EXTERN_METHOD(getKey:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)
@end
