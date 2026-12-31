from collections.abc import Callable

from fastapi import Query
from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session


class Page:
    def __init__(self, page: int = Query(1, ge=1, le=100_000), page_size: int = Query(25, ge=1, le=100)):
        self.page, self.size = page, page_size

    def result(self, items: list, total: int) -> dict:
        return {"items": items, "total": total, "page": self.page, "page_size": self.size}


def paged(db: Session, query: Select, page: Page, to_item: Callable) -> dict:
    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery()))
    rows = db.execute(query.limit(page.size).offset((page.page - 1) * page.size)).all()
    return page.result([to_item(row) for row in rows], total)
