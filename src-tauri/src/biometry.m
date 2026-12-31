#import <Foundation/Foundation.h>
#import <LocalAuthentication/LocalAuthentication.h>
#import <Security/Security.h>

// The access control belongs to the keychain item. A successful UI check
// alone cannot retrieve a protected key.
int dm_biometric(const char *action, const char *salt, const char *reason, unsigned char *key) {
    @autoreleasepool {
        LAContext *context = [LAContext new];
        NSMutableDictionary *query = [@{
            (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
            (__bridge id)kSecAttrService: @"io.github.ebeneezer.dementia.protection",
            (__bridge id)kSecAttrAccount: [NSString stringWithUTF8String:salt],
            (__bridge id)kSecUseDataProtectionKeychain: @YES,
            (__bridge id)kSecUseAuthenticationContext: context
        } mutableCopy];
        if (!strcmp(action, "delete")) {
            context.interactionNotAllowed = YES;
            return SecItemDelete((__bridge CFDictionaryRef)query) == errSecSuccess ? 1 : 0;
        }
        if (![context canEvaluatePolicy:LAPolicyDeviceOwnerAuthenticationWithBiometrics error:nil] ||
            context.biometryType != LABiometryTypeTouchID) return 0;
        context.localizedReason = [NSString stringWithUTF8String:reason];
        if (!strcmp(action,"status")) {
            context.interactionNotAllowed = YES;
            query[(__bridge id)kSecReturnAttributes] = @YES;
            CFTypeRef result = NULL;
            OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query,&result);
            if (result) CFRelease(result);
            if (status == errSecItemNotFound) return 2;
            return (status == errSecSuccess || status == errSecInteractionNotAllowed) ? 3 : 0;
        }
        if (!strcmp(action,"save")) {
            SecAccessControlRef access = SecAccessControlCreateWithFlags(kCFAllocatorDefault,
                kSecAttrAccessibleWhenUnlockedThisDeviceOnly, kSecAccessControlBiometryCurrentSet, NULL);
            if (!access) return 0;
            query[(__bridge id)kSecAttrAccessControl] = CFBridgingRelease(access);
            query[(__bridge id)kSecValueData] = [NSData dataWithBytes:key length:32];
            return SecItemAdd((__bridge CFDictionaryRef)query,NULL) == errSecSuccess ? 1 : 0;
        }
        if (strcmp(action,"read")) return 0;
        query[(__bridge id)kSecReturnData] = @YES;
        CFTypeRef value = NULL;
        if (SecItemCopyMatching((__bridge CFDictionaryRef)query,&value) != errSecSuccess) return 0;
        NSData *bytes = CFBridgingRelease(value);
        if (bytes.length != 32) return 0;
        [bytes getBytes:key length:32];
        return 4;
    }
}
