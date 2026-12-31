use serde::Serialize;
use std::fs;
use std::path::PathBuf;

#[derive(Serialize)]
pub struct CompressResponse {
    pub output_path: String,
    pub original_bytes: u64,
    pub compressed_bytes: u64,
}

#[tauri::command]
pub fn compress_document(
    input_path: String,
    output_path: Option<String>,
    preset: String,
    image_dpi: u16,
) -> Result<CompressResponse, String> {
    let input = PathBuf::from(&input_path);
    let original_bytes = fs::metadata(&input)
        .map_err(|e| format!("Gagal baca metadata file: {e}"))?
        .len();

    let output = match output_path {
        Some(p) if !p.trim().is_empty() => PathBuf::from(p),
        _ => {
            let stem = input
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("output");
            let ext = input
                .extension()
                .and_then(|s| s.to_str())
                .map(|e| format!(".{e}"))
                .unwrap_or_default();
            input.with_file_name(format!("{stem}.compressed{ext}"))
        }
    };

    let _ = (&preset, image_dpi);
    fs::copy(&input, &output).map_err(|e| format!("Gagal menyalin file output: {e}"))?;

    let compressed_bytes = fs::metadata(&output)
        .map_err(|e| format!("Gagal baca ukuran output: {e}"))?
        .len();

    Ok(CompressResponse {
        output_path: output.to_string_lossy().to_string(),
        original_bytes,
        compressed_bytes,
    })
}
