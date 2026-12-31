"""Recruiter accounts from SEED_USERS; with --demo, three openings and invented resumes;
with --volume N, the bulk history of N candidates in a scale_ database."""
import argparse
import io

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import clock
from app.auth.passwords import hash_password
from app.db import session_factory
from app.intake.routes import take_file
from app.models import Opening, Upload, User
from app.openings.schemas import OpeningInput
from app.seed_data import OPENINGS
from app.seed_volume import seed_volume
from app.settings import get_settings


def seed_users(db: Session, spec: str) -> int:
    made = 0
    for entry in filter(None, (part.strip() for part in spec.split(","))):
        pieces = entry.split(":", 2)
        if len(pieces) != 3 or len(pieces[2]) < 8:
            raise SystemExit("SEED_USERS needs email:name:password, with 8 or more password characters")
        if pieces[2].lower().startswith("change-this"):
            raise SystemExit("SEED_USERS still holds an example password: choose your own")
        email, name, password = pieces[0].strip().lower(), pieces[1].strip(), pieces[2]
        if db.scalar(select(User.id).where(func.lower(User.email) == email)) is None:
            db.add(User(email=email, name=name, password_hash=hash_password(password)))
            made += 1
    return made


def _docx(lines: list[str]) -> bytes:
    import docx

    document = docx.Document()
    for line in lines:
        document.add_paragraph(line)
    out = io.BytesIO()
    document.save(out)
    return out.getvalue()


def _scan(lines: list[str]) -> bytes:
    from PIL import Image, ImageDraw, ImageFont

    image = Image.new("RGB", (1400, 90 + 60 * len(lines)), "white")
    draw, font = ImageDraw.Draw(image), ImageFont.load_default(size=34)
    for index, line in enumerate(lines):
        draw.text((60, 40 + 60 * index), line, fill="black", font=font)
    out = io.BytesIO()
    image.save(out, "PNG")
    return out.getvalue()


def demo_files(resumes: list[list[str]]) -> list[tuple[str, bytes]]:
    """The first resume is a scan and is also sent twice; one file is unreadable."""
    files = [(f"{resumes[0][0].lower().replace(' ', '-')}-scan.png", _scan(resumes[0]))]
    files += [(f"{r[0].lower().replace(' ', '-')}.docx", _docx(r)) for r in resumes[1:]]
    return [*files, files[0], ("locked-resume.pdf", b"%PDF-1.7\nthis file is damaged\n")]


def seed_demo(db: Session) -> int:
    """Through the real intake; the processor reads the files. Simulator only."""
    if not get_settings().simulated:
        raise SystemExit("Demo data is for the simulator only")
    user = db.scalar(select(User).where(User.deleted_at.is_(None)).order_by(User.created_at).limit(1))
    if user is None:
        raise SystemExit("Set SEED_USERS first")
    files = 0
    for data in OPENINGS:
        if db.scalar(select(Opening.id).where(Opening.title == data["opening"]["title"])):
            continue
        opening = Opening(**OpeningInput(**data["opening"]).model_dump(), calling_on=True)
        db.add(opening)
        db.flush()
        upload = Upload(opening_id=opening.id, user_id=user.id, contact_confirmed=True)
        db.add(upload)
        db.flush()
        for name, content in demo_files(data["resumes"]):
            take_file(db, upload, name, content)
            files += 1
    return files


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--demo", action="store_true")
    parser.add_argument("--volume", type=int, metavar="CANDIDATES")
    args = parser.parse_args()
    with session_factory()() as db:
        if args.volume:
            print(f"rows: {seed_volume(db, args.volume)}")
            db.commit()
            return
        print(f"users added: {seed_users(db, get_settings().seed_users)}")
        clock.app_settings(db)  # the calling rules row exists before any process starts
        db.commit()
        if args.demo:
            print(f"demo files added: {seed_demo(db)}")
            db.commit()


if __name__ == "__main__":
    main()
