#import <Foundation/Foundation.h>
#import <LocalAuthentication/LocalAuthentication.h>
#import <Security/Security.h>

static NSMutableDictionary *item(NSString *service, NSString *account) {
    return [@{
        (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
        (__bridge id)kSecAttrService: service,
        (__bridge id)kSecAttrAccount: account,
        (__bridge id)kSecAttrSynchronizable: @NO
    } mutableCopy];
}

static OSStatus readKey(NSDictionary *query, unsigned char *key) {
    CFTypeRef value = NULL;
    OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &value);
    NSData *bytes = CFBridgingRelease(value);
    if (status != errSecSuccess) return status;
    if (bytes.length != 32) return errSecDecode;
    [bytes getBytes:key length:32];
    return errSecSuccess;
}

int dm_local_key(bool empty, unsigned char *key) {
    @autoreleasepool {
        NSMutableDictionary *query = item(@"io.github.ebeneezer.dementia.local.v1", @"records");
        query[(__bridge id)kSecReturnData] = @YES;
        OSStatus status = readKey(query, key);
        if (status == errSecSuccess) return 1;
        if (status != errSecItemNotFound) return 0;
        if (!empty) return 2;
        if (SecRandomCopyBytes(kSecRandomDefault, 32, key) != errSecSuccess) return 0;
        NSMutableDictionary *add = [query mutableCopy];
        [add removeObjectForKey:(__bridge id)kSecReturnData];
        add[(__bridge id)kSecAttrAccessible] = (__bridge id)kSecAttrAccessibleWhenUnlockedThisDeviceOnly;
        add[(__bridge id)kSecValueData] = [NSData dataWithBytes:key length:32];
        if (SecItemAdd((__bridge CFDictionaryRef)add, NULL) != errSecSuccess) return 0;
        return readKey(query, key) == errSecSuccess;
    }
}

int dm_biometry_kind(void) {
    @autoreleasepool {
        LAContext *context = [LAContext new];
        [context canEvaluatePolicy:LAPolicyDeviceOwnerAuthenticationWithBiometrics error:nil];
        return context.biometryType == LABiometryTypeFaceID ? 2 :
               context.biometryType == LABiometryTypeTouchID ? 1 : 0;
    }
}

// Invoked on Tauri's worker thread. Every read gets a fresh context. The
// Keychain enforces the current biometric enrollment on the bytes themselves.
int dm_biometric(const char *action, const char *salt, const char *reason, const char *caption, unsigned char *key) {
    @autoreleasepool {
        NSMutableDictionary *query = item(@"io.github.ebeneezer.dementia.protection",
                                          [NSString stringWithUTF8String:salt]);
        if (!strcmp(action, "delete")) {
            OSStatus status = SecItemDelete((__bridge CFDictionaryRef)query);
            return status == errSecSuccess || status == errSecItemNotFound;
        }
        LAContext *context = [LAContext new];
        context.localizedFallbackTitle = @"";
        if (![context canEvaluatePolicy:LAPolicyDeviceOwnerAuthenticationWithBiometrics error:nil]) return 0;
        if (!strcmp(action, "save")) {
            SecAccessControlRef control = SecAccessControlCreateWithFlags(NULL,
                kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, kSecAccessControlBiometryCurrentSet, NULL);
            if (!control) return 0;
            query[(__bridge id)kSecAttrAccessControl] = CFBridgingRelease(control);
            query[(__bridge id)kSecValueData] = [NSData dataWithBytes:key length:32];
            return SecItemAdd((__bridge CFDictionaryRef)query, NULL) == errSecSuccess;
        }
        query[(__bridge id)kSecUseAuthenticationContext] = context;
        if (!strcmp(action, "status")) {
            context.interactionNotAllowed = YES;
            query[(__bridge id)kSecReturnAttributes] = @YES;
            CFTypeRef value = NULL;
            OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &value);
            if (value) CFRelease(value);
            if (status == errSecItemNotFound) return 2;
            return status == errSecSuccess || status == errSecInteractionNotAllowed ? 3 : 0;
        }
        if (strcmp(action, "read")) return 0;
        context.localizedReason = [NSString stringWithUTF8String:reason];
        query[(__bridge id)kSecReturnData] = @YES;
        OSStatus status = readKey(query, key);
        [context invalidate];
        return status == errSecSuccess ? 4 : 0;
    }
}
