use dementia_core::{Result, Vault};
use windows_sys::Win32::{
    Foundation::{GetLastError, ERROR_NOT_FOUND},
    Security::Credentials::{
        CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC,
    },
};
use zeroize::{Zeroize, Zeroizing};

// The desktop plugin maps every read error to "no entry" and uses roaming
// credentials. The vault key must stay in this user's local Windows profile.
pub fn vault(_: &tauri::AppHandle, empty: bool) -> Result<Vault> {
    let mut target: Vec<_> = "io.github.ebeneezer.dementia.local.v1"
        .encode_utf16()
        .chain([0])
        .collect();
    if let Some(vault) = read(&target)? {
        return Ok(vault);
    }
    if !empty {
        return Err("missing-key");
    }
    let mut key = Zeroizing::new([0u8; 32]);
    getrandom::getrandom(&mut *key).map_err(|_| "random")?;
    let credential = CREDENTIALW {
        Type: CRED_TYPE_GENERIC,
        TargetName: target.as_mut_ptr(),
        CredentialBlob: key.as_mut_ptr(),
        CredentialBlobSize: key.len() as u32,
        Persist: CRED_PERSIST_LOCAL_MACHINE,
        ..Default::default()
    };
    // SAFETY: target is terminated and both buffers outlive CredWriteW.
    if unsafe { CredWriteW(&credential, 0) } == 0 {
        return Err("keystore");
    }
    read(&target)?.ok_or("keystore")
}

fn read(target: &[u16]) -> Result<Option<Vault>> {
    let mut credential = std::ptr::null_mut();
    // SAFETY: target includes its trailing NUL. On success Windows owns the
    // returned allocation until CredFree. Vault copies the key before cleanup.
    unsafe {
        if CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut credential) == 0 {
            return if GetLastError() == ERROR_NOT_FOUND {
                Ok(None)
            } else {
                Err("keystore")
            };
        }
        let entry = &*credential;
        let result = if entry.CredentialBlobSize == 32 && !entry.CredentialBlob.is_null() {
            let key = std::slice::from_raw_parts_mut(entry.CredentialBlob, 32);
            let value = Vault::from_key(key);
            key.zeroize();
            value.map(Some)
        } else {
            Err("keystore")
        };
        CredFree(credential.cast());
        result
    }
}
