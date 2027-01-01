#import <Foundation/Foundation.h>
#import <LocalAuthentication/LocalAuthentication.h>
#import <Security/Security.h>

extern int dm_touch_id(const char *, const char *, const void *, unsigned char *);
extern BOOL dm_prompt(LAContext *, NSString *) API_AVAILABLE(macos(12.0));

// Retain access to existing Data Protection Keychain items. New slots use
// CryptoKit's Secure Enclave directly, including in the ad-hoc preview.
int dm_biometric(const char *action, const char *salt, const char *reason, const char *caption, unsigned char *key) {
    @autoreleasepool {
        LAContext *context = [LAContext new];
        BOOL deleting = !strcmp(action, "delete");
        if (!deleting && (![context canEvaluatePolicy:LAPolicyDeviceOwnerAuthenticationWithBiometrics error:nil] ||
            context.biometryType != LABiometryTypeTouchID)) return 0;
        int local = dm_touch_id("status", salt, (__bridge const void *)context, key);
        if (local == 0) return 0;
        if (!strcmp(action, "read")) {
            context.localizedReason = [NSString stringWithUTF8String:reason];
            context.localizedFallbackTitle = @"";
            if (@available(macOS 12.0, *)) {
                if (!dm_prompt(context, [NSString stringWithUTF8String:caption])) return 0;
                // The same LAContext must authorize the actual key operation.
                // Never let Keychain open a second dialog.
                context.interactionNotAllowed = YES;
            }
        }
        if (local == 3) {
            if (!strcmp(action, "status")) return 3;
            if (!strcmp(action, "save")) return 0;
            return dm_touch_id(action, salt, (__bridge const void *)context, key);
        }
        if (!strcmp(action, "save")) return dm_touch_id(action, salt, (__bridge const void *)context, key);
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
        OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query,&value);
        [context invalidate];
        if (status != errSecSuccess) return 0;
        NSData *bytes = CFBridgingRelease(value);
        if (bytes.length != 32) return 0;
        [bytes getBytes:key length:32];
        return 4;
    }
}
