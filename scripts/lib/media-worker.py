#!/usr/bin/env python3
"""
Deterministic, parallel, non-destructive image optimizer worker for TMR AI Car Care.
"""
from concurrent.futures import ProcessPoolExecutor
import hashlib
import io
import json
import os
import sys
from PIL import Image, ImageFile, ImageOps

ImageFile.LOAD_TRUNCATED_IMAGES = True


def file_sha8(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:8]


def encode_variant(
    im: Image.Image,
    fmt: str,
    quality: int,
    speed: int = 6,
    lossless: bool = False,
) -> bytes:
    buf = io.BytesIO()
    if fmt == "avif":
        save_im = im if im.mode in ("RGB", "RGBA") else im.convert("RGBA" if "A" in im.getbands() else "RGB")
        if lossless:
            save_im.save(buf, "AVIF", quality=92, speed=4)
        else:
            save_im.save(buf, "AVIF", quality=quality, speed=speed)
    elif fmt == "webp":
        save_im = im if im.mode in ("RGB", "RGBA") else im.convert("RGBA" if "A" in im.getbands() else "RGB")
        if lossless:
            save_im.save(buf, "WEBP", lossless=True, quality=100, method=5)
        else:
            save_im.save(buf, "WEBP", quality=quality, method=5)
    else:
        raise ValueError(f"Unsupported format: {fmt}")
    return buf.getvalue()


def write_hashed(out_dir: str, stem: str, ext: str, data: bytes, width: int, height: int) -> dict:
    os.makedirs(out_dir, exist_ok=True)
    digest = file_sha8(data)
    filename = f"{stem}.{digest}.{ext}"
    full_path = os.path.join(out_dir, filename)
    with open(full_path, "wb") as f:
        f.write(data)
    return {
        "filename": filename,
        "bytes": len(data),
        "width": width,
        "height": height,
        "sha8": digest,
    }


def _process_single_image(args: tuple) -> tuple:
    repo_root, job = args
    rel_src = job["sourcePath"].lstrip("/")
    src_full = os.path.join(repo_root, "public", *rel_src.split("/"))
    if not os.path.isfile(src_full):
        raise FileNotFoundError(f"Missing image source: {src_full}")

    out_subdir = os.path.join(repo_root, "public", "opt", "images", job["slug"])
    os.makedirs(out_subdir, exist_ok=True)

    im = ImageOps.exif_transpose(Image.open(src_full))
    has_alpha = "A" in im.getbands() and any(a < 255 for a in im.getchannel("A").getdata())
    im_conv = im.convert("RGBA" if has_alpha else "RGB")
    orig_w, orig_h = im_conv.size

    widths = sorted(set(w for w in job["widths"] if w <= orig_w) | {min(orig_w, max(job["widths"]))})
    if not widths:
        widths = [orig_w]
    lossless = bool(job.get("lossless", False))
    q_avif = job.get("avifQuality", 86 if has_alpha else 82)
    q_webp = job.get("webpQuality", 94 if has_alpha else 93)

    avif_sources = []
    webp_sources = []
    fallback_webp = ""

    for w in widths:
        h = max(1, round(orig_h * (w / orig_w)))
        resized = im_conv if (w == orig_w and h == orig_h) else im_conv.resize((w, h), Image.Resampling.LANCZOS)
        stem = f"w{w}"
        avif_meta = write_hashed(
            out_subdir, stem, "avif", encode_variant(resized, "avif", q_avif, 5, lossless=lossless), w, h
        )
        webp_meta = write_hashed(
            out_subdir, stem, "webp", encode_variant(resized, "webp", q_webp, 5, lossless=lossless), w, h
        )
        avif_sources.append({
            "url": f"/opt/images/{job['slug']}/{avif_meta['filename']}",
            "w": w,
            "h": h,
            "bytes": avif_meta["bytes"],
        })
        webp_sources.append({
            "url": f"/opt/images/{job['slug']}/{webp_meta['filename']}",
            "w": w,
            "h": h,
            "bytes": webp_meta["bytes"],
        })
        fallback_webp = f"/opt/images/{job['slug']}/{webp_meta['filename']}"

    return (
        job["publicPath"],
        {
            "sourceSha256": job["sourceSha256"],
            "width": orig_w,
            "height": orig_h,
            "hasAlpha": has_alpha,
            "fallback": fallback_webp,
            "avif": avif_sources,
            "webp": webp_sources,
            "originalBytes": os.path.getsize(src_full),
        },
    )


def build_image_jobs(repo_root: str, jobs: list) -> dict:
    workers = max(1, min(os.cpu_count() or 4, 8))
    results = {}
    with ProcessPoolExecutor(max_workers=workers) as pool:
        for public_path, rec in pool.map(_process_single_image, [(repo_root, j) for j in jobs]):
            results[public_path] = rec
    return results


def main():
    mode = sys.argv[1]
    repo_root = sys.argv[2]
    if mode == "--images":
        spec_path = sys.argv[3]
        with open(spec_path, "r", encoding="utf-8") as f:
            jobs = json.load(f)
        out = build_image_jobs(repo_root, jobs)
        print(json.dumps(out, indent=2))
    else:
        raise SystemExit(f"Unknown mode: {mode}")


if __name__ == "__main__":
    main()
