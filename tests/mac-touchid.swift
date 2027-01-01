import CryptoKit
import Foundation

// Hosted macOS runners don't have a fingerprint reader. Exercise the exact
// persisted format with a software key standing in for the hardware operation.
@main struct TouchIDTest {
    static func main() throws {
        let account = UUID().uuidString
        let bytes = Data(0..<32)
        let key = P256.KeyAgreement.PrivateKey()
        let slot = try TouchIDSlot(bytes, account: account, handle: Data([1]), publicKey: key.publicKey)
        let encoded = try JSONEncoder().encode(slot)
        let stored = try JSONDecoder().decode(TouchIDSlot.self, from: encoded)
        func read(_ item: TouchIDSlot, _ id: String, _ k: P256.KeyAgreement.PrivateKey) throws -> Data {
            try item.open(account: id) { try k.sharedSecretFromKeyAgreement(with: $0) }
        }
        let recovered = try read(stored, account, key)
        precondition(recovered == bytes)
        precondition((try? read(stored, UUID().uuidString, key)) == nil)
        precondition((try? read(stored, account, P256.KeyAgreement.PrivateKey())) == nil)
        var fields = try JSONDecoder().decode([String:Data].self, from: encoded)
        for field in ["handle", "peer", "sealed"] {
            fields[field]![0] ^= 1
            let changed = try JSONDecoder().decode(TouchIDSlot.self, from: JSONEncoder().encode(fields))
            precondition((try? read(changed, account, key)) == nil)
            fields[field]![0] ^= 1
        }
        print("Touch ID slot round trip, isolation and integrity passed (software test)")
    }
}
