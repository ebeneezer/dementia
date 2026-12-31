use dementia_core::{Result, Vault};
use windows_sys::Win32::{
    Foundation::{GetLastError, ERROR_NOT_FOUND},
    Security::Credentials::{
        CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE,
        CRED_TYPE_GENERIC,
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
    if let Some(bytes) = read(&target)? {
        return Vault::from_key(&*bytes);
    }
    if !empty {
        return Err("missing-key");
    }
    let mut key = Zeroizing::new([0u8; 32]);
    getrandom::getrandom(&mut *key).map_err(|_| "random")?;
    write(&mut target, &mut key)?;
    Vault::from_key(&*read(&target)?.ok_or("keystore")?)
}

fn write(target: &mut [u16], key: &mut [u8; 32]) -> Result<()> {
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
    Ok(())
}

fn read(target: &[u16]) -> Result<Option<Zeroizing<[u8; 32]>>> {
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
            let mut value = Zeroizing::new([0u8; 32]);
            value.copy_from_slice(key);
            key.zeroize();
            Ok(Some(value))
        } else {
            Err("keystore")
        };
        CredFree(credential.cast());
        result
    }
}

#[tauri::command]
pub fn languages() -> Result<Vec<String>> {
    // MUI returns only installed display languages. App languages have their
    // own preference order and do not require a Windows display language pack.
    use ::windows::System::UserProfile::GlobalizationPreferences;
    let preferred = GlobalizationPreferences::Languages().map_err(|_| "locale")?;
    let count = preferred.Size().map_err(|_| "locale")?;
    if count == 0 {
        return Err("locale");
    }
    (0..count)
        .map(|index| {
            preferred
                .GetAt(index)
                .map(|tag| tag.to_string())
                .map_err(|_| "locale")
        })
        .collect()
}

#[tauri::command]
pub fn regional_locale() -> Result<String> {
    use windows_sys::Win32::Globalization::GetUserDefaultLocaleName;
    // LOCALE_NAME_MAX_LENGTH
    let mut buffer = [0u16; 85];
    // SAFETY: the length is in UTF-16 units including the terminating NUL.
    let len = unsafe { GetUserDefaultLocaleName(buffer.as_mut_ptr(), buffer.len() as i32) };
    if len <= 1 {
        return Err("locale");
    }
    Ok(String::from_utf16_lossy(&buffer[..len as usize - 1]))
}

// Desktop applications must associate the Hello prompt with their HWND.
// The local Credential Manager entry is never a synced device grant.
#[tauri::command(async)]
pub fn biometric(
    window: tauri::Window,
    action: String,
    salt: String,
    data: String,
    reason: String,
) -> Result<String> {
    use ::windows::{
        core::{factory, HSTRING},
        Security::Credentials::UI::{
            UserConsentVerificationResult as Consent, UserConsentVerifier as Verifier,
            UserConsentVerifierAvailability as Availability,
        },
        Win32::System::WinRT::{
            IUserConsentVerifierInterop, RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED,
        },
    };
    use base64::{engine::general_purpose::STANDARD, Engine};
    use windows_future::IAsyncOperation;
    if salt.len() != 36 || !salt.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-') {
        return Err("invalid-id");
    }
    let mut target: Vec<u16> = format!("io.github.ebeneezer.dementia.protection.{salt}")
        .encode_utf16()
        .chain([0])
        .collect();
    if action == "delete" {
        return if unsafe { CredDeleteW(target.as_ptr(), CRED_TYPE_GENERIC, 0) } != 0 {
            Ok("ok".into())
        } else {
            Err("keystore")
        };
    }
    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { RoUninitialize() }
        }
    }
    unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.map_err(|_| "unavailable")?;
    let _apartment = Apartment;
    let interop = factory::<Verifier, IUserConsentVerifierInterop>().map_err(|_| "unavailable")?;
    let available = Verifier::CheckAvailabilityAsync()
        .and_then(|op| op.join())
        .map_err(|_| "unavailable")?;
    if available != Availability::Available {
        return Err("unavailable");
    }
    if action == "status" {
        return Ok(if read(&target)?.is_some() {
            "saved"
        } else {
            "available"
        }
        .into());
    }
    let handle = window.hwnd().map_err(|_| "unavailable")?;
    let consent = unsafe {
        interop.RequestVerificationForWindowAsync::<IAsyncOperation<Consent>>(
            handle,
            &HSTRING::from(reason),
        )
    }
    .and_then(|op| op.join())
    .map_err(|_| "unavailable")?;
    if consent != Consent::Verified {
        return Err("canceled");
    }
    match action.as_str() {
        "save" => {
            let mut key = Zeroizing::new([0u8; 32]);
            if STANDARD
                .decode_slice(Zeroizing::new(data).as_bytes(), &mut *key)
                .map_err(|_| "invalid-key")?
                != 32
            {
                return Err("invalid-key");
            }
            write(&mut target, &mut key)?;
            Ok("ok".into())
        }
        "read" => Ok(STANDARD.encode(&*read(&target)?.ok_or("keystore")?)),
        _ => Err("invalid-action"),
    }
}
