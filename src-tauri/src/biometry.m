#import <Foundation/Foundation.h>
#import <LocalAuthentication/LocalAuthentication.h>
#import <Security/Security.h>

extern int dm_touch_id(const char *, const char *, const char *, unsigned char *);

// Retain access to existing Data Protection Keychain items. New slots use
// CryptoKit's Secure Enclave directly, including in the ad-hoc preview.
int dm_biometric(const char *action, const char *salt, const char *reason, unsigned char *key) {
    @autoreleasepool {
        LAContext *context = [LAContext new];
        BOOL deleting = !strcmp(action, "delete");
        if (!deleting && (![context canEvaluatePolicy:LAPolicyDeviceOwnerAuthenticationWithBiometrics error:nil] ||
            context.biometryType != LABiometryTypeTouchID)) return 0;
        int local = dm_touch_id("status", salt, reason, key);
        if (local == 0) return 0;
        if (local == 3) {
            if (!strcmp(action, "status")) return 3;
            if (!strcmp(action, "save")) return 0;
            return dm_touch_id(action, salt, reason, key);
        }
        if (!strcmp(action, "save")) return dm_touch_id(action, salt, reason, key);
        NSMutableDictionary *query = [@{
            (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
            (__bridge id)kSecAttrService: @"io.github.ebeneezer.dementia.protection",
            (__bridge id)kSecAttrAccount: [NSString stringWithUTF8String:salt],
            (__bridge id)kSecUseDataProtectionKeychain: @YES,
            (__bridge id)kSecUseAuthenticationContext: context
        } mutableCopy];
        if (deleting) {
            context.interactionNotAllowed = YES;
            return SecItemDelete((__bridge CFDictionaryRef)query) == errSecSuccess ? 1 : 0;
        }
        context.localizedReason = [NSString stringWithUTF8String:reason];
        if (!strcmp(action,"status")) {
            context.interactionNotAllowed = YES;
            query[(__bridge id)kSecReturnAttributes] = @YES;
            CFTypeRef result = NULL;
            OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query,&result);
            if (result) CFRelease(result);
            if (status == errSecItemNotFound || status == errSecMissingEntitlement) return 2;
            return (status == errSecSuccess || status == errSecInteractionNotAllowed) ? 3 : 0;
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
