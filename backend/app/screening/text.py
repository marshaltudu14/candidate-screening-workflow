"""Text out of PDF, DOCX and images. OCR (Tesseract) for scans. Nothing leaves the machine."""
import io
import zipfile

from app.screening.types import Unreadable

PDF = "application/pdf"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
IMAGES = {"image/png", "image/jpeg", "image/tiff", "image/webp"}
MAX_PAGES = 10
MAX_PIXELS = 40_000_000
MAX_EXPANDED = 50 * 1024 * 1024


def sniff(data: bytes) -> str | None:
    """Type from the content, never from the name."""
    if data.startswith(b"%PDF-"):
        return PDF
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith((b"II*\x00", b"MM\x00*")):
        return "image/tiff"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data.startswith(b"PK\x03\x04"):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                if "word/document.xml" in archive.namelist():
                    return DOCX
        except zipfile.BadZipFile:
            return None
    return None


def _ocr(image) -> str:
    import pytesseract

    if image.width * image.height > MAX_PIXELS:
        raise Unreadable("image too large")
    return pytesseract.image_to_string(image, lang="eng+hin", timeout=90)


def _pdf(data: bytes) -> str:
    import pypdfium2

    document = pypdfium2.PdfDocument(data)
    try:
        pages = []
        for index in range(min(len(document), MAX_PAGES)):
            page = document[index]
            text = page.get_textpage().get_text_range()
            if len(text.strip()) < 50:
                width, height = page.get_size()
                if width * height * (200 / 72) ** 2 > MAX_PIXELS:
                    raise Unreadable("page too large")
                text = _ocr(page.render(scale=200 / 72).to_pil())
            pages.append(text)
        return "\n".join(pages)
    finally:
        document.close()


def _docx(data: bytes) -> str:
    import docx

    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        if sum(i.file_size for i in archive.infolist()) > MAX_EXPANDED:
            raise Unreadable("expands too far")
    document = docx.Document(io.BytesIO(data))
    lines = [p.text for p in document.paragraphs]
    for table in document.tables:
        for row in table.rows:
            lines.append(" | ".join(dict.fromkeys(cell.text for cell in row.cells)))
    return "\n".join(lines)


def _image(data: bytes) -> str:
    from PIL import Image

    with Image.open(io.BytesIO(data)) as image:
        if image.width * image.height > MAX_PIXELS:
            raise Unreadable("image too large")
        return _ocr(image.convert("RGB"))


class LocalExtractor:
    def extract(self, data: bytes, mime: str) -> str:
        try:
            if mime == PDF:
                text = _pdf(data)
            elif mime == DOCX:
                text = _docx(data)
            elif mime in IMAGES:
                text = _image(data)
            else:
                raise Unreadable("unsupported")
        except Unreadable:
            raise
        except Exception as error:  # any parser or OCR failure means the file cannot be used
            raise Unreadable(type(error).__name__) from None
        text = text.replace("\x00", "").replace("\r", "")
        if len(text.strip()) < 30:
            raise Unreadable("no text")
        return text[:200_000]
