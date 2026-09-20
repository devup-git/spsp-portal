#!/usr/bin/env python3
"""
================================================================================
SPSP Certificate Generation Template Engine (spsp_template_engine.py)
================================================================================
Society for Peace Studies & Practice (SPSP) - Automated Certificate Generation Engine

Features:
- Dynamic typography with TrueType font embedding (Black Kiyrand, Unifraktur, Helvetica/Arial).
- Auto-scaling text algorithms preventing collisions for long member names and post-nominals.
- Automated cleaning/inpainting of static background artifacts on legacy templates.
- High-resolution QR code generation with direct verification URL encoding.
- Headshot photo handling (local paths, direct URLs, Google Drive streaming, base64 data URIs).
- Precision date alignment centered over underline fill segments.
- Batch processing from CSV files, JSON lists, Python dicts, or CLI invocation.
- Dual export: Vector-embedded standard A4 Portrait PDFs (595.28 x 841.89 pt) and high-res PNGs.

Author: SPSP Certificate Engineering Team
================================================================================
"""

import os
import sys
import re
import math
import json
import argparse
import datetime
from pathlib import Path
from typing import Optional, Dict, Any, List, Union, Tuple
from dataclasses import dataclass, field

from PIL import Image, ImageDraw, ImageFont, ImageFilter
import qrcode
import pymupdf  # PyMuPDF for PDF assembly and vector handling


# ─────────────────────────────────────────────────────────────────────────────
# CONSTANTS & PALETTE
# ─────────────────────────────────────────────────────────────────────────────
CANVAS_WIDTH = 1414
CANVAS_HEIGHT = 2000
CENTER_X = CANVAS_WIDTH // 2  # 707 px

# PDF A4 Portrait Standard (points: 72 points per inch)
PDF_A4_WIDTH_PT = 595.28
PDF_A4_HEIGHT_PT = 841.89
SCALE_X = PDF_A4_WIDTH_PT / CANVAS_WIDTH    # ~0.42099
SCALE_Y = PDF_A4_HEIGHT_PT / CANVAS_HEIGHT  # ~0.420945

# Brand Color Palette
COLOR_DEEP_NAVY = (10, 28, 71)        # #0A1C47 - Primary text / Recipient name
COLOR_SPSP_RED = (217, 38, 38)       # #D92626 - Certificate number & Post-nominal
COLOR_GOLD = (194, 154, 76)          # #C29A4C - Accents
COLOR_WHITE = (255, 255, 255)        # #FFFFFF - Backgrounds / Cards
COLOR_BLACK = (0, 0, 0)              # #000000 - QR codes

# Category Codes
CATEGORY_CODES: Dict[str, str] = {
    "Student Member": "SM",
    "Associate Member": "AM",
    "Full Member": "FM",
    "Fellow": "F",
    "Honorary Fellow": "HF",
    "Institutional Member": "IM",
}

# Category Post-Nominals
CATEGORY_POST_NOMINALS: Dict[str, str] = {
    "Fellow": "fspsp",
    "Honorary Fellow": "fspsp (Hon)",
}

# Template Image Filenames (Searched within assets directory)
TEMPLATE_FILENAMES: Dict[str, List[str]] = {
    "Student Member": [
        "student member_template.jpg",
        "spsp_template_student_member_new.jpg",
        "student_member.jpg",
    ],
    "Associate Member": [
        "Assocate member_template.jpg",
        "spsp_template_associate_member_new.jpg",
        "Associate member.jpg",
    ],
    "Full Member": [
        "full member_template.jpg",
        "spsp_template_full_member_new.jpg",
        "full member.jpg",
    ],
    "Fellow": [
        "fellow_template1.jpg",
        "spsp_template_fellow_new.jpg",
        "fellow.jpg",
    ],
    "Honorary Fellow": [
        "fellow_template1.jpg",
        "spsp_template_fellow_new.jpg",
        "fellow.jpg",
    ],
    "Institutional Member": [
        "full member_template.jpg",
        "spsp_template_full_member_new.jpg",
        "full member.jpg",
    ],
}


# ─────────────────────────────────────────────────────────────────────────────
# DATA STRUCTURES
# ─────────────────────────────────────────────────────────────────────────────
@dataclass
class MemberRecord:
    """Represents a single certificate recipient row."""
    full_name: str
    membership_category: str
    membership_number: Optional[str] = None
    verification_code: Optional[str] = None
    issue_date: Union[str, datetime.date, datetime.datetime] = field(default_factory=datetime.date.today)
    expiry_date: Optional[Union[str, datetime.date, datetime.datetime]] = None
    photo_url: Optional[str] = None
    verification_url: Optional[str] = None
    serial_number: Optional[int] = None
    year: Optional[int] = None

    def __post_init__(self):
        # Auto-compute year if not given
        if self.year is None:
            if isinstance(self.issue_date, (datetime.date, datetime.datetime)):
                self.year = self.issue_date.year
            elif isinstance(self.issue_date, str):
                match = re.search(r"\b(19\d\d|20\d\d)\b", self.issue_date)
                self.year = int(match.group(1)) if match else datetime.date.today().year
            else:
                self.year = datetime.date.today().year

        # Auto-generate membership number if missing
        if not self.membership_number:
            code = CATEGORY_CODES.get(self.membership_category, "MB")
            serial = self.serial_number or 1
            self.membership_number = f"SPSP/{code}/{self.year}/{str(serial).zfill(3)}"

        # Auto-generate verification code if missing
        if not self.verification_code:
            code = CATEGORY_CODES.get(self.membership_category, "MB")
            serial = self.serial_number or 1
            self.verification_code = f"SPSP-{code}-{self.year}-{str(serial).zfill(4)}"

        # Auto-generate verification URL if missing
        if not self.verification_url:
            self.verification_url = f"https://spsp.org.ng/verify/{self.verification_code}"


# ─────────────────────────────────────────────────────────────────────────────
# HELPER UTILITIES
# ─────────────────────────────────────────────────────────────────────────────
def find_asset_path(filename: str, extra_search_dirs: Optional[List[str]] = None) -> Optional[Path]:
    """Searches for an asset file in multiple candidate directories."""
    script_dir = Path(__file__).resolve().parent
    workspace_root = script_dir.parents[2] if "artifacts" in script_dir.parts else script_dir.parent

    search_dirs = [
        script_dir,
        script_dir / "assets",
        workspace_root / "artifacts" / "api-server" / "assets",
        workspace_root / "assets",
        workspace_root / "attached_assets",
    ]
    if extra_search_dirs:
        search_dirs = [Path(d) for d in extra_search_dirs] + search_dirs

    for d in search_dirs:
        candidate = d / filename
        if candidate.is_file():
            return candidate

    return None


def transform_google_drive_url(url: str) -> str:
    """Transforms Google Drive shareable URLs to direct streamable image URLs."""
    if not url or not isinstance(url, str):
        return url
    url = url.strip()

    # Pattern: /file/d/{id}
    m = re.search(r"/file/d/([a-zA-Z0-9_-]+)", url)
    if m:
        return f"https://lh3.googleusercontent.com/d/{m.group(1)}"

    # Pattern: ?id={id} or &id={id}
    m = re.search(r"[?&]id=([a-zA-Z0-9_-]+)", url)
    if m:
        return f"https://lh3.googleusercontent.com/d/{m.group(1)}"

    # Pattern: /open?id={id}
    m = re.search(r"/open\?id=([a-zA-Z0-9_-]+)", url)
    if m:
        return f"https://lh3.googleusercontent.com/d/{m.group(1)}"

    return url


def parse_date_parts(date_val: Union[str, datetime.date, datetime.datetime]) -> Tuple[str, str, str]:
    """
    Parses a date into (day_str, month_str, year_2digit).
    Examples: ('04', 'JUNE', '26') or ('09', 'MARCH', '10')
    """
    if isinstance(date_val, (datetime.date, datetime.datetime)):
        day = f"{date_val.day:02d}"
        month = date_val.strftime("%B").upper()
        year_short = f"{date_val.year % 100:02d}"
        return day, month, year_short

    date_str = str(date_val).strip()

    # Try ISO YYYY-MM-DD
    try:
        dt = datetime.datetime.fromisoformat(date_str.replace("Z", "+00:00"))
        return f"{dt.day:02d}", dt.strftime("%B").upper(), f"{dt.year % 100:02d}"
    except Exception:
        pass

    # Try standard formats: DD/MM/YYYY, DD-MM-YYYY, YYYY/MM/DD
    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d", "%d %B %Y", "%d %b %Y", "%B %d, %Y"):
        try:
            dt = datetime.datetime.strptime(date_str, fmt)
            return f"{dt.day:02d}", dt.strftime("%B").upper(), f"{dt.year % 100:02d}"
        except Exception:
            continue

    # Fallback regex extraction
    match = re.search(r"(\d{1,2})[^\w]+([a-zA-Z]+|\d{1,2})[^\w]+(\d{2,4})", date_str)
    if match:
        day_num = int(match.group(1))
        year_val = int(match.group(3))
        year_short = f"{year_val % 100:02d}"
        month_part = match.group(2)
        if month_part.isalpha():
            return f"{day_num:02d}", month_part.upper(), year_short
        else:
            m_num = int(month_part)
            m_name = datetime.date(2000, max(1, min(12, m_num)), 1).strftime("%B").upper()
            return f"{day_num:02d}", m_name, year_short

    return "__", "____________", "__"


def format_title_cased_name(name: str) -> str:
    """Formats recipient full name properly preserving honorifics (Dr., Prof., Barr., etc.)."""
    parts = name.strip().split()
    formatted_parts = []
    for p in parts:
        # Preserve known upper-case acronyms
        if p.upper() in {"SAN", "MON", "OFR", "CON", "CFR", "OON", "MBE", "OBE", "JP", "FSPSP", "SPSP", "II", "III", "IV"}:
            formatted_parts.append(p.upper())
        elif p.lower().startswith("mc") and len(p) > 2:
            formatted_parts.append("Mc" + p[2:].capitalize())
        elif "." in p:
            # Honorifics like Dr. or initials like T.
            subparts = p.split(".")
            formatted_parts.append(".".join(sp.capitalize() for sp in subparts))
        elif "-" in p:
            # Hyphenated names
            subparts = p.split("-")
            formatted_parts.append("-".join(sp.capitalize() for sp in subparts))
        else:
            formatted_parts.append(p.capitalize())
    return " ".join(formatted_parts)


# ─────────────────────────────────────────────────────────────────────────────
# CORE ENGINE CLASS
# ─────────────────────────────────────────────────────────────────────────────
class SPSPCertificateEngine:
    """
    Primary template rendering and batch certificate generation engine.
    """

    def __init__(self, assets_dir: Optional[Union[str, Path]] = None):
        self.script_dir = Path(__file__).resolve().parent
        if assets_dir:
            self.assets_dir = Path(assets_dir)
        else:
            self.assets_dir = self.script_dir

        self.font_cache: Dict[str, ImageFont.FreeTypeFont] = {}
        self.template_cache: Dict[str, Image.Image] = {}

    def get_font(self, font_name: str, size: int) -> ImageFont.FreeTypeFont:
        """Loads and caches TrueType fonts with automatic fallbacks."""
        cache_key = f"{font_name}_{size}"
        if cache_key in self.font_cache:
            return self.font_cache[cache_key]

        font_path = find_asset_path(font_name, [str(self.assets_dir)])
        if font_path and font_path.is_file():
            try:
                font = ImageFont.truetype(str(font_path), size)
                self.font_cache[cache_key] = font
                return font
            except Exception as e:
                print(f"[WARN] Error loading font {font_path}: {e}", file=sys.stderr)

        # Fallback sequence
        fallbacks = [
            "BlackKiyrand-Regular.ttf",
            "UnifrakturMaguntia-Book.ttf",
            "UnifrakturCook-Bold.ttf",
            "arial.ttf",
            "Arial.ttf",
            "DejaVuSans.ttf",
        ]
        for fb in fallbacks:
            fb_path = find_asset_path(fb, [str(self.assets_dir)])
            if fb_path and fb_path.is_file():
                try:
                    font = ImageFont.truetype(str(fb_path), size)
                    self.font_cache[cache_key] = font
                    return font
                except Exception:
                    continue

        font = ImageFont.load_default()
        self.font_cache[cache_key] = font
        return font

    def get_clean_template(self, category: str) -> Image.Image:
        """
        Loads the category template and applies automated inpainting to clean
        static background artifacts (e.g. static 'Fspsp' on Fellow template).
        """
        candidate_names = TEMPLATE_FILENAMES.get(category, ["full member_template.jpg"])
        template_path = None
        for name in candidate_names:
            p = find_asset_path(name, [str(self.assets_dir)])
            if p:
                template_path = p
                break

        if not template_path:
            raise FileNotFoundError(f"No template found for category '{category}' in assets.")

        cache_key = str(template_path)
        if cache_key in self.template_cache:
            return self.template_cache[cache_key].copy()

        img = Image.open(template_path).convert("RGB")
        if img.size != (CANVAS_WIDTH, CANVAS_HEIGHT):
            img = img.resize((CANVAS_WIDTH, CANVAS_HEIGHT), Image.Resampling.LANCZOS)

        # ── Automated Inpainting for Fellow Template Static Artifact ──────────
        # Fellow template historically contained a static green 'Fspsp' at (X:1110..1220, Y:1030..1085)
        if category in ("Fellow", "Honorary Fellow") or "fellow" in template_path.name.lower():
            self._clean_fellow_static_artifact(img)

        self.template_cache[cache_key] = img
        return img.copy()

    def _clean_fellow_static_artifact(self, img: Image.Image) -> None:
        """Cleans static sample text from the Fellow template canvas."""
        # Clean region X: 1100..1235, Y: 1025..1090
        # Background is an ivory/warm off-white gradient (~255, 245, 244)
        box = (1100, 1025, 1235, 1090)
        patch = Image.new("RGB", (box[2] - box[0], box[3] - box[1]), (255, 245, 244))
        img.paste(patch, box)

    def generate_qr_image(self, url: str, size: int = 230) -> Image.Image:
        """Generates a high-contrast QR code image."""
        qr = qrcode.QRCode(
            version=None,
            error_correction=qrcode.constants.ERROR_CORRECT_M,
            box_size=10,
            border=1,
        )
        qr.add_data(url)
        qr.make(fit=True)
        qr_img = qr.make_image(fill_color="black", back_color="white").convert("RGB")
        qr_img = qr_img.resize((size, size), Image.Resampling.LANCZOS)
        return qr_img

    def fetch_or_load_photo(self, photo_source: str) -> Optional[Image.Image]:
        """Loads a photo from local path, direct URL, Google Drive link, or base64 data."""
        if not photo_source or not isinstance(photo_source, str):
            return None

        clean_source = transform_google_drive_url(photo_source.strip())

        # Check Base64 data URI
        if clean_source.startswith("data:"):
            try:
                import base64
                from io import BytesIO
                b64_str = clean_source.split(",", 1)[1]
                data = base64.b64decode(b64_str)
                return Image.open(BytesIO(data)).convert("RGB")
            except Exception as e:
                print(f"[WARN] Error decoding base64 photo: {e}", file=sys.stderr)
                return None

        # Check HTTP / HTTPS URL
        if clean_source.startswith("http://") or clean_source.startswith("https://"):
            try:
                import urllib.request
                from io import BytesIO
                req = urllib.request.Request(
                    clean_source,
                    headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) SPSPCertEngine/1.0"}
                )
                with urllib.request.urlopen(req, timeout=10) as resp:
                    return Image.open(BytesIO(resp.read())).convert("RGB")
            except Exception as e:
                # Try fallback for Google Drive links
                if "googleusercontent.com" in clean_source or "drive.google.com" in photo_source:
                    id_match = re.search(r"(?:file/d/|[?&]id=)([a-zA-Z0-9_-]+)", photo_source)
                    if id_match:
                        fb_url = f"https://drive.google.com/thumbnail?id={id_match.group(1)}&sz=w1000"
                        try:
                            fb_req = urllib.request.Request(
                                fb_url,
                                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) SPSPCertEngine/1.0"}
                            )
                            with urllib.request.urlopen(fb_req, timeout=10) as fb_resp:
                                return Image.open(BytesIO(fb_resp.read())).convert("RGB")
                        except Exception:
                            pass
                print(f"[WARN] Error downloading photo from {clean_source}: {e}", file=sys.stderr)
                return None

        # Check Local File Path
        local_p = Path(clean_source)
        if local_p.is_file():
            try:
                return Image.open(local_p).convert("RGB")
            except Exception as e:
                print(f"[WARN] Error reading local photo {local_p}: {e}", file=sys.stderr)

        # Asset Search
        found = find_asset_path(clean_source, [str(self.assets_dir)])
        if found:
            try:
                return Image.open(found).convert("RGB")
            except Exception:
                pass

        return None

    def render_certificate_image(self, record: MemberRecord) -> Image.Image:
        """
        Renders the complete certificate onto the high-resolution canvas.
        Returns a PIL Image (1414 x 2000 px).
        """
        canvas = self.get_clean_template(record.membership_category)
        draw = ImageDraw.Draw(canvas)

        # ── 1. Top-Right Photo or Clean Cover Placeholder ─────────────────────
        # Symmetrical square photo box: X: 1049..1279, Y: 180..410 (size = 230x230 px, matching QR code)
        photo_box = (1049, 180, 1279, 410)
        is_photo_category = record.membership_category in ("Full Member", "Fellow", "Honorary Fellow", "Institutional Member")
        photo_img = self.fetch_or_load_photo(record.photo_url) if record.photo_url else None

        if is_photo_category and photo_img:
            # Draw crisp white card backing
            draw.rectangle(
                (photo_box[0] - 4, photo_box[1] - 4, photo_box[2] + 4, photo_box[3] + 4),
                fill=COLOR_WHITE,
                outline=COLOR_GOLD,
                width=2,
            )
            # Resize photo preserving aspect ratio & crop center
            target_w = photo_box[2] - photo_box[0]
            target_h = photo_box[3] - photo_box[1]
            fitted_photo = self._fit_and_crop(photo_img, target_w, target_h)
            canvas.paste(fitted_photo, (photo_box[0], photo_box[1]))
        elif not is_photo_category:
            # Cleanly cover the top-right placeholder icon with background color
            bg_sample = canvas.getpixel((1050, 260))
            draw.rectangle(
                (1045, 175, 1285, 415),
                fill=bg_sample,
                outline=None,
            )

        # ── 2. Top-Left Certificate Number & QR Code ──────────────────────────
        # Draw QR Code over the top-left placeholder box (size = 230x230 px)
        qr_img = self.generate_qr_image(record.verification_url, size=230)
        # White pad behind QR code for reliable contrast
        draw.rectangle((131, 176, 369, 414), fill=COLOR_WHITE)
        canvas.paste(qr_img, (135, 180))

        # Draw Certificate Number above QR Code, ON TOP of the gold bordered line (Red text)
        # Gold line is at Y=141..144; CAC/IT/NO 21194 is at Y=118..139
        # Positioning at (90, 114) places the text baseline at Y=138, directly atop the gold line
        cert_no_text = record.membership_number
        cert_size = 24
        cert_no_font = self.get_font("arial.ttf", cert_size)
        while cert_size > 16:
            font_cand = self.get_font("arial.ttf", cert_size)
            bbox = font_cand.getbbox(cert_no_text)
            if (bbox[2] - bbox[0]) <= 330:
                cert_no_font = font_cand
                break
            cert_size -= 1

        draw.text((90, 114), cert_no_text, font=cert_no_font, fill=COLOR_SPSP_RED)

        # ── 3. Recipient Full Name (+ Post-Nominal for Fellow) ─────────────────
        formatted_name = format_title_cased_name(record.full_name)
        post_nominal = CATEGORY_POST_NOMINALS.get(record.membership_category, "")

        max_name_width = 1050  # Safe horizontal boundary (px)
        initial_font_size = 76
        min_font_size = 36

        if post_nominal:
            display_name = f"{formatted_name}, "
            curr_size = initial_font_size

            while curr_size > min_font_size:
                name_font = self.get_font("BlackKiyrand-Regular.ttf", curr_size)
                post_font = self.get_font("BlackKiyrand-Regular.ttf", curr_size)

                name_bbox = name_font.getbbox(display_name)
                post_bbox = post_font.getbbox(post_nominal)

                name_w = name_bbox[2] - name_bbox[0]
                post_w = post_bbox[2] - post_bbox[0]
                total_w = name_w + post_w

                if total_w <= max_name_width:
                    break
                curr_size -= 2

            name_font = self.get_font("BlackKiyrand-Regular.ttf", curr_size)
            post_font = self.get_font("BlackKiyrand-Regular.ttf", curr_size)
            name_bbox = name_font.getbbox(display_name)
            post_bbox = post_font.getbbox(post_nominal)
            name_w = name_bbox[2] - name_bbox[0]
            post_w = post_bbox[2] - post_bbox[0]
            total_w = name_w + post_w

            start_x = CENTER_X - (total_w // 2)
            name_y = 960  # Y anchor for Black Kiyrand

            draw.text((start_x, name_y), display_name, font=name_font, fill=COLOR_DEEP_NAVY)
            draw.text((start_x + name_w, name_y), post_nominal, font=post_font, fill=COLOR_SPSP_RED)
        else:
            curr_size = initial_font_size
            while curr_size > min_font_size:
                name_font = self.get_font("BlackKiyrand-Regular.ttf", curr_size)
                name_bbox = name_font.getbbox(formatted_name)
                name_w = name_bbox[2] - name_bbox[0]
                if name_w <= max_name_width:
                    break
                curr_size -= 2

            name_font = self.get_font("BlackKiyrand-Regular.ttf", curr_size)
            name_bbox = name_font.getbbox(formatted_name)
            name_w = name_bbox[2] - name_bbox[0]
            start_x = CENTER_X - (name_w // 2)
            name_y = 960

            draw.text((start_x, name_y), formatted_name, font=name_font, fill=COLOR_DEEP_NAVY)

        # ── 4. Issue Date Line Alignment ──────────────────────────────────────
        # "Dated this [day] Day of [month] 20[yr]"
        # Landmark underline centers: Day=534 px, Month=865 px, Year=1074 px, Y=1545 px
        day_str, month_str, yr_str = parse_date_parts(record.issue_date)
        date_font = self.get_font("arial.ttf", 26)

        # Day center
        d_bbox = date_font.getbbox(day_str)
        d_w = d_bbox[2] - d_bbox[0]
        draw.text((534 - (d_w // 2), 1528), day_str, font=date_font, fill=COLOR_DEEP_NAVY)

        # Month center
        m_bbox = date_font.getbbox(month_str)
        m_w = m_bbox[2] - m_bbox[0]
        draw.text((865 - (m_w // 2), 1528), month_str, font=date_font, fill=COLOR_DEEP_NAVY)

        # Year center
        y_bbox = date_font.getbbox(yr_str)
        y_w = y_bbox[2] - y_bbox[0]
        draw.text((1074 - (y_w // 2), 1528), yr_str, font=date_font, fill=COLOR_DEEP_NAVY)

        return canvas

    def _fit_and_crop(self, img: Image.Image, target_w: int, target_h: int) -> Image.Image:
        """Crops and fits an image to exact dimensions maintaining aspect ratio."""
        orig_w, orig_h = img.size
        aspect_target = target_w / target_h
        aspect_orig = orig_w / orig_h

        if aspect_orig > aspect_target:
            new_w = int(orig_h * aspect_target)
            left = (orig_w - new_w) // 2
            img = img.crop((left, 0, left + new_w, orig_h))
        else:
            new_h = int(orig_w / aspect_target)
            top = (orig_h - new_h) // 4  # Bias slightly toward top for headshots
            img = img.crop((0, top, orig_w, top + new_h))

        return img.resize((target_w, target_h), Image.Resampling.LANCZOS)

    def generate_certificate(
        self,
        record: Union[MemberRecord, Dict[str, Any]],
        output_pdf_path: str,
        output_png_path: Optional[str] = None,
    ) -> str:
        """
        Generates an individual certificate PDF (and optional PNG preview).
        """
        if isinstance(record, dict):
            record = MemberRecord(**record)

        # 1. Render high-resolution raster image
        cert_img = self.render_certificate_image(record)

        # 2. Save PNG if requested
        if output_png_path:
            os.makedirs(os.path.dirname(os.path.abspath(output_png_path)), exist_ok=True)
            cert_img.save(output_png_path, "PNG", quality=95)

        # 3. Create standard compliant A4 Portrait PDF via PyMuPDF
        os.makedirs(os.path.dirname(os.path.abspath(output_pdf_path)), exist_ok=True)

        doc = pymupdf.open()
        page = doc.new_page(width=PDF_A4_WIDTH_PT, height=PDF_A4_HEIGHT_PT)

        from io import BytesIO
        img_buffer = BytesIO()
        cert_img.save(img_buffer, format="JPEG", quality=95, optimize=True)
        img_bytes = img_buffer.getvalue()

        rect = pymupdf.Rect(0, 0, PDF_A4_WIDTH_PT, PDF_A4_HEIGHT_PT)
        page.insert_image(rect, stream=img_bytes)

        # Set PDF Metadata
        doc.set_metadata({
            "title": f"SPSP Certificate - {record.full_name}",
            "author": "Society for Peace Studies & Practice (SPSP)",
            "subject": f"{record.membership_category} Certificate",
            "keywords": f"SPSP, Certificate, {record.membership_number}, {record.membership_category}",
            "creator": "SPSP Certificate Generation Engine",
        })

        doc.save(output_pdf_path, deflate=True, garbage=4)
        doc.close()

        return output_pdf_path

    def generate_batch(
        self,
        records: List[Union[MemberRecord, Dict[str, Any]]],
        output_dir: str,
        merge_pdf_path: Optional[str] = None,
        save_pngs: bool = False,
    ) -> List[str]:
        """
        Generates certificates for a batch of member records.
        Optionally creates a merged multi-page PDF.
        """
        os.makedirs(output_dir, exist_ok=True)
        generated_pdfs: List[str] = []

        for idx, rec in enumerate(records, 1):
            if isinstance(rec, dict):
                rec = MemberRecord(**rec)

            safe_name = re.sub(r"[^\w\-]", "_", rec.full_name).strip("_")
            safe_code = re.sub(r"[^\w\-]", "_", rec.membership_number).strip("_")
            filename_base = f"{idx:03d}_{safe_code}_{safe_name}"

            pdf_path = os.path.join(output_dir, f"{filename_base}.pdf")
            png_path = os.path.join(output_dir, f"{filename_base}.png") if save_pngs else None

            self.generate_certificate(rec, pdf_path, png_path)
            generated_pdfs.append(pdf_path)

        if merge_pdf_path and generated_pdfs:
            merged_doc = pymupdf.open()
            for p in generated_pdfs:
                src_doc = pymupdf.open(p)
                merged_doc.insert_pdf(src_doc)
                src_doc.close()

            os.makedirs(os.path.dirname(os.path.abspath(merge_pdf_path)), exist_ok=True)
            merged_doc.save(merge_pdf_path, deflate=True, garbage=4)
            merged_doc.close()

        return generated_pdfs

    def generate_from_csv(
        self,
        csv_path: str,
        output_dir: str,
        merge_pdf_path: Optional[str] = None,
        save_pngs: bool = False,
    ) -> List[str]:
        """Loads member records from CSV and executes batch certificate generation."""
        import csv

        records: List[MemberRecord] = []
        with open(csv_path, mode="r", encoding="utf-8-sig") as f:
            reader = csv.DictReader(f)
            for row in reader:
                full_name = row.get("full_name") or row.get("Name") or row.get("FULL NAME") or row.get("Recipient") or ""
                category = row.get("membership_category") or row.get("Category") or row.get("CATEGORY") or "Full Member"
                number = row.get("membership_number") or row.get("Number") or row.get("CERT_NO") or None
                date_val = row.get("issue_date") or row.get("Date") or row.get("DATE") or datetime.date.today()
                photo = row.get("photo_url") or row.get("Photo") or row.get("PHOTO") or None

                if full_name:
                    records.append(MemberRecord(
                        full_name=full_name.strip(),
                        membership_category=category.strip(),
                        membership_number=number.strip() if number else None,
                        issue_date=date_val,
                        photo_url=photo.strip() if photo else None,
                    ))

        return self.generate_batch(records, output_dir, merge_pdf_path, save_pngs)


# ─────────────────────────────────────────────────────────────────────────────
# CLI & DEMO ENTRYPOINT
# ─────────────────────────────────────────────────────────────────────────────
def run_sample_generation(engine: SPSPCertificateEngine, out_dir: str):
    """Generates verification sample certificates for all 4 categories."""
    print("=" * 70)
    print("Generating SPSP Reference Sample Certificates...")
    print("=" * 70)

    logo_path = find_asset_path("spsp_logo.png")
    photo_source = str(logo_path) if logo_path else None

    samples = [
        MemberRecord(
            full_name="Adewale Yusuf Benson",
            membership_category="Student Member",
            membership_number="SPSP/SM/2026/0001",
            issue_date="2026-06-04",
        ),
        MemberRecord(
            full_name="Aminat Omolola Sani",
            membership_category="Associate Member",
            membership_number="SPSP/AM/2026/0001",
            issue_date="2026-06-04",
        ),
        MemberRecord(
            full_name="Dr. John Tor Tsuwa",
            membership_category="Full Member",
            membership_number="SPSP/FM/2026/0001",
            issue_date="2026-06-04",
            photo_url=photo_source,
        ),
        MemberRecord(
            full_name="Dr. Tamen T. Tamen",
            membership_category="Fellow",
            membership_number="SPSP/F/2026/0001",
            issue_date="2026-06-04",
            photo_url=photo_source,
        ),
    ]

    merged_pdf = os.path.join(out_dir, "SPSP_Batch_Samples_Merged.pdf")
    results = engine.generate_batch(samples, out_dir, merge_pdf_path=merged_pdf, save_pngs=True)

    print(f"Generated {len(results)} individual certificates:")
    for r in results:
        print(f"  [OK] {r}")
    print(f"Merged Batch Catalog: {merged_pdf}")
    print("=" * 70)


def main():
    parser = argparse.ArgumentParser(description="SPSP Certificate Generation Engine")
    parser.add_argument("--csv", type=str, help="Path to input CSV file containing member rows")
    parser.add_argument("--out", type=str, default="./output_certs", help="Output directory for generated PDFs")
    parser.add_argument("--merge", action="store_true", help="Merge all batch certificates into a single multi-page PDF")
    parser.add_argument("--png", action="store_true", help="Also generate high-resolution PNG image previews")
    parser.add_argument("--sample", action="store_true", help="Generate reference sample certificates across all categories")

    args = parser.parse_args()
    engine = SPSPCertificateEngine()

    if args.sample or (not args.csv and len(sys.argv) == 1):
        run_sample_generation(engine, args.out)
    elif args.csv:
        merge_path = os.path.join(args.out, "Merged_Certificates.pdf") if args.merge else None
        print(f"Processing CSV batch from: {args.csv}")
        results = engine.generate_from_csv(args.csv, args.out, merge_path, args.png)
        print(f"Successfully generated {len(results)} certificates in {args.out}")


if __name__ == "__main__":
    main()
