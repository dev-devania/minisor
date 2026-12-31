use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::ImageFormat;
use serde::Serialize;
use std::fs::{self, File};
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Serialize)]
pub struct CompressResponse {
    pub output_path: String,
    pub original_bytes: u64,
    pub compressed_bytes: u64,
    pub applied_preset: String,
    pub fallback_used: bool,
    pub note: String,
}

struct TempFileGuard {
    path: PathBuf,
    keep: bool,
}

impl TempFileGuard {
    fn new(path: PathBuf) -> Self {
        Self { path, keep: false }
    }

    fn disarm(&mut self) {
        self.keep = true;
    }
}

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        if !self.keep {
            let _ = fs::remove_file(&self.path);
        }
    }
}

fn normalize_preset(preset: &str) -> &'static str {
    match preset.trim().to_lowercase().as_str() {
        "max" | "maximum" | "extreme" | "paling kecil" | "smallest" => "max",
        "quality" | "high" | "sharp" | "tajam" => "quality",
        _ => "balanced",
    }
}

/// Mengembalikan (max_dim_px, jpeg_quality, deflate_level_opt)
fn preset_settings(preset: &str, image_dpi: u16) -> (u32, u8, Option<i64>) {
    let normalized = normalize_preset(preset);

    let dpi_scale: f32 = match image_dpi {
        0..=96 => 0.75,
        97..=150 => 1.0,
        151..=220 => 1.25,
        _ => 1.5,
    };

    match normalized {
        "max" => {
            let dim = (1100.0 * dpi_scale).clamp(720.0, 1600.0) as u32;
            let q = if image_dpi <= 96 { 52 } else { 62 };
            (dim, q, Some(9))
        }
        "quality" => {
            let dim = (2200.0 * dpi_scale).clamp(1600.0, 4096.0) as u32;
            let q = if image_dpi >= 220 { 92 } else { 86 };
            (dim, q, Some(4))
        }
        _ => {
            let dim = (1600.0 * dpi_scale).clamp(1024.0, 2560.0) as u32;
            let q = if image_dpi <= 96 { 68 } else { 76 };
            (dim, q, Some(6))
        }
    }
}

fn is_ooxml_media_image(name: &str) -> Option<ImageFormat> {
    let lower = name.to_lowercase();
    let in_media = lower.starts_with("word/media/")
        || lower.starts_with("xl/media/")
        || lower.starts_with("ppt/media/");
    if !in_media {
        return None;
    }

    if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        Some(ImageFormat::Jpeg)
    } else if lower.ends_with(".png") {
        Some(ImageFormat::Png)
    } else {
        None
    }
}

fn compress_image_bytes(
    bytes: &[u8],
    format: ImageFormat,
    max_dim: u32,
    jpeg_quality: u8,
) -> Option<Vec<u8>> {
    let img = image::load_from_memory_with_format(bytes, format).ok()?;
    let (w, h) = (img.width(), img.height());

    let resized = if w > max_dim || h > max_dim {
        img.resize(max_dim, max_dim, FilterType::Lanczos3)
    } else {
        img
    };

    let mut out = Vec::new();
    match format {
        ImageFormat::Jpeg => {
            let rgb = resized.to_rgb8();
            let mut encoder = JpegEncoder::new_with_quality(&mut out, jpeg_quality);
            encoder.encode_image(&rgb).ok()?;
        }
        ImageFormat::Png => {
            // Coba encode PNG; jika tidak mengecil dan ukuran aslinya besar, biarkan pemanggil fallback
            resized
                .write_to(&mut Cursor::new(&mut out), ImageFormat::Png)
                .ok()?;
        }
        _ => return None,
    }

    if out.len() < bytes.len() {
        Some(out)
    } else {
        None
    }
}

fn compress_ooxml_zip(
    input: &Path,
    output: &Path,
    preset: &str,
    image_dpi: u16,
) -> Result<(usize, usize), String> {
    let file = File::open(input).map_err(|e| format!("Gagal buka file OOXML: {e}"))?;
    let mut archive = ZipArchive::new(file).map_err(|e| format!("Gagal baca arsip ZIP: {e}"))?;

    let out_file = File::create(output).map_err(|e| format!("Gagal buat file output: {e}"))?;
    let mut writer = ZipWriter::new(out_file);

    let (max_dim, jpeg_quality, deflate_level) = preset_settings(preset, image_dpi);
    let options = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Deflated)
        .compression_level(deflate_level);

    let mut media_seen = 0usize;
    let mut media_shrunk = 0usize;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Gagal baca entry ZIP: {e}"))?;
        let name = entry.name().to_string();

        if entry.is_dir() {
            writer
                .add_directory(&name, options)
                .map_err(|e| format!("Gagal tambah folder ZIP: {e}"))?;
            continue;
        }

        let mut buf = Vec::with_capacity(entry.size() as usize);
        entry
            .read_to_end(&mut buf)
            .map_err(|e| format!("Gagal baca isi {name}: {e}"))?;

        let final_bytes = if let Some(fmt) = is_ooxml_media_image(&name) {
            media_seen += 1;
            match compress_image_bytes(&buf, fmt, max_dim, jpeg_quality) {
                Some(compressed) => {
                    media_shrunk += 1;
                    compressed
                }
                None => buf,
            }
        } else {
            buf
        };

        writer
            .start_file(&name, options)
            .map_err(|e| format!("Gagal tulis header {name}: {e}"))?;
        writer
            .write_all(&final_bytes)
            .map_err(|e| format!("Gagal tulis isi {name}: {e}"))?;
    }

    writer
        .finish()
        .map_err(|e| format!("Gagal finalisasi ZIP: {e}"))?;
    Ok((media_seen, media_shrunk))
}

#[tauri::command]
pub fn compress_document(
    input_path: String,
    output_path: Option<String>,
    preset: String,
    image_dpi: u16,
) -> Result<CompressResponse, String> {
    let normalized_preset = normalize_preset(&preset).to_string();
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
            input.with_file_name(format!("{stem}.{normalized_preset}{ext}"))
        }
    };

    if let Some(parent) = output.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Gagal buat folder output: {e}"))?;
        }
    }

    let ext = input
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();

    let seq = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let temp_output = output.with_extension(format!("tmp_compress_{}_{}", std::process::id(), seq));
    let mut temp_guard = TempFileGuard::new(temp_output.clone());

    let (fallback_used, note) = match ext.as_str() {
        "docx" | "xlsx" | "pptx" => {
            let (media_seen, media_shrunk) =
                compress_ooxml_zip(&input, &temp_output, &normalized_preset, image_dpi)?;
            let temp_size = fs::metadata(&temp_output)
                .map_err(|e| format!("Gagal baca ukuran temp: {e}"))?
                .len();

            if temp_size < original_bytes {
                if output.exists() {
                    let _ = fs::remove_file(&output);
                }
                fs::rename(&temp_output, &output)
                    .map_err(|e| format!("Gagal pindahkan hasil kompresi: {e}"))?;
                temp_guard.disarm();
                (
                    false,
                    format!(
                        "OOXML dikompresi ({media_shrunk}/{media_seen} media mengecil, preset {normalized_preset})"
                    ),
                )
            } else {
                let _ = fs::remove_file(&temp_output);
                fs::copy(&input, &output)
                    .map_err(|e| format!("Gagal menyalin file asli: {e}"))?;
                (
                    true,
                    format!(
                        "Hasil kompresi tidak lebih kecil ({media_shrunk}/{media_seen} media mengecil); disalin ulang"
                    ),
                )
            }
        }
        _ => {
            fs::copy(&input, &output)
                .map_err(|e| format!("Gagal menyalin file output: {e}"))?;
            (
                true,
                "Fallback copy: kompresi PDF native belum aktif di backend".to_string(),
            )
        }
    };

    let compressed_bytes = fs::metadata(&output)
        .map_err(|e| format!("Gagal baca ukuran output: {e}"))?
        .len();

    Ok(CompressResponse {
        output_path: output.to_string_lossy().to_string(),
        original_bytes,
        compressed_bytes,
        applied_preset: normalized_preset,
        fallback_used,
        note,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgb, Rgba};
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_temp_path(label: &str, ext: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        std::env::temp_dir().join(format!("compress_app_{label}_{nanos}.{ext}"))
    }

    fn build_sample_jpeg(width: u32, height: u32) -> Vec<u8> {
        let img = ImageBuffer::from_fn(width, height, |x, y| {
            let r = ((x * 255) / width.max(1)) as u8;
            let g = ((y * 255) / height.max(1)) as u8;
            let b = (((x + y) * 255) / (width + height).max(1)) as u8;
            Rgb([r, g, b])
        });

        let mut bytes = Vec::new();
        let mut encoder = JpegEncoder::new_with_quality(&mut bytes, 98);
        encoder.encode_image(&img).expect("encode jpeg dummy");
        bytes
    }

    fn build_sample_rgba_png(width: u32, height: u32) -> Vec<u8> {
        let img: ImageBuffer<Rgba<u8>, Vec<u8>> = ImageBuffer::from_fn(width, height, |x, y| {
            let alpha: u8 = if (x + y) % 2 == 0 { 255 } else { 128 };
            Rgba([200u8, 100u8, 50u8, alpha])
        });

        let mut bytes = Vec::new();
        img.write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
            .expect("encode png rgba dummy");
        bytes
    }

    fn build_fake_docx(path: &Path, image_bytes: &[u8]) {
        let file = File::create(path).expect("buat dummy docx");
        let mut writer = ZipWriter::new(file);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);

        writer.start_file("[Content_Types].xml", options).unwrap();
        writer
            .write_all(b"<Types></Types>")
            .expect("tulis content types");

        writer.start_file("word/document.xml", options).unwrap();
        writer
            .write_all(b"<w:document><w:body/></w:document>")
            .expect("tulis document xml");

        writer.start_file("word/media/image1.jpg", options).unwrap();
        writer.write_all(image_bytes).expect("tulis media jpeg");

        writer.finish().expect("finalisasi dummy docx");
    }

    #[test]
    fn preset_max_is_smaller_than_quality_on_large_docx() {
        let input_path = unique_temp_path("input_preset", "docx");
        let out_quality = unique_temp_path("out_quality", "docx");
        let out_max = unique_temp_path("out_max", "docx");

        let large_jpeg = build_sample_jpeg(3600, 2700);
        build_fake_docx(&input_path, &large_jpeg);

        let res_q = compress_document(
            input_path.to_string_lossy().to_string(),
            Some(out_quality.to_string_lossy().to_string()),
            "Tajam".to_string(),
            150,
        )
        .expect("preset Tajam harus sukses");

        let res_m = compress_document(
            input_path.to_string_lossy().to_string(),
            Some(out_max.to_string_lossy().to_string()),
            "Paling Kecil".to_string(),
            150,
        )
        .expect("preset Paling Kecil harus sukses");

        assert_eq!(res_q.applied_preset, "quality");
        assert_eq!(res_m.applied_preset, "max");
        assert!(
            res_m.compressed_bytes < res_q.compressed_bytes,
            "max ({}) harus lebih kecil dari quality ({})",
            res_m.compressed_bytes,
            res_q.compressed_bytes
        );

        let _ = fs::remove_file(&input_path);
        let _ = fs::remove_file(&out_quality);
        let _ = fs::remove_file(&out_max);
    }

    #[test]
    fn compress_document_shrinks_ooxml_with_large_jpeg() {
        let input_path = unique_temp_path("input", "docx");
        let output_path = unique_temp_path("output", "docx");

        let large_jpeg = build_sample_jpeg(3200, 2400);
        build_fake_docx(&input_path, &large_jpeg);

        let result = compress_document(
            input_path.to_string_lossy().to_string(),
            Some(output_path.to_string_lossy().to_string()),
            "balanced".to_string(),
            150,
        )
        .expect("compress_document harus sukses");

        assert!(output_path.exists(), "file output harus terbuat");
        assert!(!result.fallback_used);
        assert!(result.compressed_bytes < result.original_bytes);

        let _ = fs::remove_file(&input_path);
        let _ = fs::remove_file(&output_path);
    }

    #[test]
    fn compress_document_preserves_transparent_png_entry() {
        let input_path = unique_temp_path("input_rgba", "docx");
        let output_path = unique_temp_path("output_rgba", "docx");

        let png_bytes = build_sample_rgba_png(800, 600);
        let file = File::create(&input_path).expect("buat dummy docx rgba");
        let mut writer = ZipWriter::new(file);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);

        writer.start_file("[Content_Types].xml", options).unwrap();
        writer.write_all(b"<Types></Types>").unwrap();
        writer.start_file("word/document.xml", options).unwrap();
        writer
            .write_all(b"<w:document><w:body/></w:document>")
            .unwrap();
        writer.start_file("word/media/image1.png", options).unwrap();
        writer.write_all(&png_bytes).unwrap();
        writer.finish().unwrap();

        let res = compress_document(
            input_path.to_string_lossy().to_string(),
            Some(output_path.to_string_lossy().to_string()),
            "Seimbang".to_string(),
            150,
        )
        .expect("compress_document png harus sukses");

        assert_eq!(res.applied_preset, "balanced");
        assert!(output_path.exists());

        let out_file = File::open(&output_path).unwrap();
        let mut archive = ZipArchive::new(out_file).unwrap();
        assert!(archive.by_name("word/media/image1.png").is_ok());

        let _ = fs::remove_file(&input_path);
        let _ = fs::remove_file(&output_path);
    }

    #[test]
    fn compress_document_handles_already_small_ooxml_safely() {
        let input_path = unique_temp_path("input_tiny", "docx");
        let output_path = unique_temp_path("output_tiny", "docx");

        let tiny_jpeg = build_sample_jpeg(32, 32);
        build_fake_docx(&input_path, &tiny_jpeg);

        let result = compress_document(
            input_path.to_string_lossy().to_string(),
            Some(output_path.to_string_lossy().to_string()),
            "balanced".to_string(),
            150,
        )
        .expect("fallback ukuran harus tetap sukses");

        assert!(output_path.exists());
        assert!(result.compressed_bytes <= result.original_bytes);
        if !result.fallback_used {
            assert!(result.compressed_bytes < result.original_bytes);
        }

        let _ = fs::remove_file(&input_path);
        let _ = fs::remove_file(&output_path);
    }

    #[test]
    fn compress_document_falls_back_for_pdf() {
        let input_path = unique_temp_path("input", "pdf");
        let output_path = unique_temp_path("output", "pdf");

        fs::write(&input_path, b"%PDF-1.4 dummy content").expect("tulis dummy pdf");

        let result = compress_document(
            input_path.to_string_lossy().to_string(),
            Some(output_path.to_string_lossy().to_string()),
            "balanced".to_string(),
            150,
        )
        .expect("fallback pdf harus sukses");

        assert_eq!(result.original_bytes, result.compressed_bytes);
        assert!(result.fallback_used);
        assert!(output_path.exists());

        let _ = fs::remove_file(&input_path);
        let _ = fs::remove_file(&output_path);
    }
}
