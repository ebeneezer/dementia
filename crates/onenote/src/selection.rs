//! Only the selected file is available. The parser sees only a logical
//! name, never a path that needs URL decoding or shell quoting.
use onenote_parser::FileSystem;
use std::io::{self, Read};
use typed_path::{TypedPath, TypedPathBuf};
#[cfg(not(target_arch = "wasm32"))]
#[derive(Clone, Copy)]
pub(crate) struct Selection<'a>(pub(crate) &'a std::path::Path);

#[cfg(target_arch = "wasm32")]
#[derive(Clone, Copy)]
pub(crate) struct Selection<'a>(pub(crate) &'a std::sync::Mutex<Option<Vec<u8>>>);

impl FileSystem for Selection<'_> {
    #[cfg(not(target_arch = "wasm32"))]
    fn open_file(
        &self,
        _: TypedPath,
    ) -> io::Result<std::sync::Arc<dyn onenote_parser::fs::FileSource>> {
        // Preserve the OS encoding, verbatim-path handling on Windows and
        // the parser's positional reads. Never derive a path from file text.
        #[cfg(unix)]
        let selected = {
            use std::os::unix::ffi::OsStrExt;
            TypedPath::unix(self.0.as_os_str().as_bytes())
        };
        #[cfg(windows)]
        let selected = TypedPath::windows(
            self.0
                .to_str()
                .ok_or(io::ErrorKind::InvalidInput)?
                .as_bytes(),
        );
        onenote_parser::fs::native_fs::NativeFs {}.open_file(selected)
    }
    #[cfg(not(target_arch = "wasm32"))]
    fn read_file(&self, _: TypedPath) -> io::Result<Vec<u8>> {
        std::fs::read(self.0)
    }
    #[cfg(target_arch = "wasm32")]
    fn read_file(&self, _: TypedPath) -> io::Result<Vec<u8>> {
        self.0
            .lock()
            .ok()
            .and_then(|mut slot| slot.take())
            .ok_or_else(|| io::ErrorKind::NotFound.into())
    }
    fn read_dir(&self, _: TypedPath) -> io::Result<Vec<TypedPathBuf>> {
        Err(io::ErrorKind::Unsupported.into())
    }
    fn canonicalize(&self, _: TypedPath) -> io::Result<TypedPathBuf> {
        Err(io::ErrorKind::Unsupported.into())
    }
    fn is_directory(&self, _: TypedPath) -> io::Result<bool> {
        Ok(false)
    }
    fn exists(&self, _: TypedPath) -> io::Result<bool> {
        Ok(false)
    }
    fn write_file(&self, _: TypedPath, _: &[u8]) -> io::Result<()> {
        Err(io::ErrorKind::PermissionDenied.into())
    }
    fn stream_to_file(&self, _: TypedPath, _: &mut dyn Read) -> io::Result<()> {
        Err(io::ErrorKind::PermissionDenied.into())
    }
    fn make_dir(&self, _: TypedPath) -> io::Result<()> {
        Err(io::ErrorKind::PermissionDenied.into())
    }
}
