import CryptoKit
import Foundation
import LocalAuthentication
import Security

// An ad-hoc app cannot rely on access to a provisioned keychain group.
// Only the Secure Enclave can use the opaque key representation. The other
// private key used while sealing is ephemeral and is never persisted.
struct TouchIDSlot: Codable {
    let handle: Data
    let peer: Data
    let sealed: Data

    private static func wrappingKey(_ secret: SharedSecret, account: String) -> SymmetricKey {
        secret.hkdfDerivedSymmetricKey(using: SHA256.self,
            salt: Data("io.github.ebeneezer.dementia.TouchID.v1".utf8),
            sharedInfo: Data(account.utf8), outputByteCount: 32)
    }

    init(_ bytes: Data, account: String, handle: Data, publicKey: P256.KeyAgreement.PublicKey) throws {
        let ephemeral = P256.KeyAgreement.PrivateKey()
        let shared = try ephemeral.sharedSecretFromKeyAgreement(with: publicKey)
        self.handle = handle
        peer = ephemeral.publicKey.x963Representation
        let box = try AES.GCM.seal(bytes, using: Self.wrappingKey(shared, account: account),
                                   authenticating: handle + peer)
        guard let combined = box.combined else { throw CocoaError(.fileWriteUnknown) }
        sealed = combined
    }

    func open(account: String, agreement: (P256.KeyAgreement.PublicKey) throws -> SharedSecret) throws -> Data {
        let shared = try agreement(P256.KeyAgreement.PublicKey(x963Representation: peer))
        return try AES.GCM.open(AES.GCM.SealedBox(combined: sealed),
            using: Self.wrappingKey(shared, account: account), authenticating: handle + peer)
    }
}

@_cdecl("dm_touch_id")
public func touchID(_ operation: UnsafePointer<CChar>, _ salt: UnsafePointer<CChar>,
                    _ authentication: UnsafeRawPointer, _ key: UnsafeMutablePointer<UInt8>) -> Int32 {
    let account = String(cString: salt)
    guard let id = UUID(uuidString: account) else { return 0 }
    let action = String(cString: operation)
    let fm = FileManager.default
    do {
        let base = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask,
                              appropriateFor: nil, create: false)
        let dir = base.appendingPathComponent("io.github.ebeneezer.dementia/TouchID", isDirectory: true)
        let file = dir.appendingPathComponent(id.uuidString)
        // 2 = no local slot, so the caller can still consult the legacy keychain.
        if action == "status" { return fm.fileExists(atPath: file.path) ? 3 : 2 }
        if action == "delete" {
            try fm.removeItem(at: file)
            return 1
        }
        guard SecureEnclave.isAvailable else { return 0 }
        if action == "save" {
            guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
                [.privateKeyUsage, .biometryCurrentSet], nil) else { return 0 }
            let privateKey = try SecureEnclave.P256.KeyAgreement.PrivateKey(accessControl: access)
            let slot = try TouchIDSlot(Data(bytesNoCopy: key, count: 32, deallocator: .none),
                account: account, handle: privateKey.dataRepresentation, publicKey: privateKey.publicKey)
            try fm.createDirectory(at: dir, withIntermediateDirectories: true,
                                   attributes: [.posixPermissions: 0o700])
            // Publish only a complete file and never replace a previous slot.
            let tmp = dir.appendingPathComponent(UUID().uuidString + ".tmp")
            defer { try? fm.removeItem(at: tmp) }
            try JSONEncoder().encode(slot).write(to: tmp, options: .withoutOverwriting)
            try fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: tmp.path)
            try fm.linkItem(at: tmp, to: file)
            return 1
        }
        guard action == "read" else { return 0 }
        let slot = try JSONDecoder().decode(TouchIDSlot.self, from: Data(contentsOf: file))
        let context = Unmanaged<LAContext>.fromOpaque(authentication).takeUnretainedValue()
        defer { context.invalidate() }
        let privateKey = try SecureEnclave.P256.KeyAgreement.PrivateKey(
            dataRepresentation: slot.handle, authenticationContext: context)
        var bytes = try slot.open(account: account) { try privateKey.sharedSecretFromKeyAgreement(with: $0) }
        defer { bytes.resetBytes(in: 0..<bytes.count) }
        guard bytes.count == 32 else { return 0 }
        bytes.copyBytes(to: key, count: 32)
        return 4
    } catch {
        let failure = error as NSError
        NSLog("Dementia Touch ID: %@ %ld", failure.domain, failure.code)
        return 0
    }
}
