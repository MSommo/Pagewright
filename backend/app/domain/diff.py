"""Human-readable differences between two versions of a CV. Pure functions, no I/O.

Used for version history ("what did the assistant change?"), dry-run previews, and the approve/reject step.
"""

from __future__ import annotations

from typing import Any

from .catalog import body_sections, get_layout, in_body, one_column
from .models import Resume, Section


def _short(text: str, n: int = 40) -> str:
    text = " ".join(text.split())
    return text if len(text) <= n else text[: n - 1] + "…"


def _items(sec: Section) -> list[Any]:
    return list(getattr(sec, "items", []))


def _item_label(sec: Section, it: Any) -> str:
    kind = sec.kind
    label = (it.title or it.organisation) if kind == "entries" else it.name if kind == "levels" else it.label if kind == "links" else ""
    return label or "item"


def _changed_fields(a: Any, b: Any) -> list[str]:
    da, db = a.model_dump(exclude={"id"}), b.model_dump(exclude={"id"})
    return [k for k in db if da.get(k) != db[k]]


def _zone_label(layout_id: str, zone: str) -> str:
    if one_column(layout_id) and in_body(zone):
        zone = "body"
    return next((z.label for z in get_layout(layout_id).zones if z.id == zone), zone)


def diff_resumes(old: Resume, new: Resume) -> list[str]:
    """What changed from `old` to `new`, one short line per change; empty if nothing did."""
    out: list[str] = []

    if old.layoutId != new.layoutId:
        out.append(f"Layout: {old.layoutId} → {new.layoutId}")
    if old.basics.headline != new.basics.headline:
        out.append(f"Headline: “{_short(old.basics.headline)}” → “{_short(new.basics.headline)}”")
    personal = _changed_fields(old.basics, new.basics)
    personal = [k for k in personal if k != "headline"]
    if personal:
        out.append(f"Personal info changed ({', '.join(personal)})")

    olds = {s.id: s for s in old.sections}
    news = {s.id: s for s in new.sections}

    for sid, s in news.items():
        if sid not in olds:
            where = f" in {_zone_label(new.layoutId, s.zone)}" if s.zone else " (not shown in the CV)"
            out.append(f"Added section “{s.title}”{where}")
    for sid, s in olds.items():
        if sid not in news:
            out.append(f"Deleted section “{s.title}”")

    for sid, n in news.items():
        o = olds.get(sid)
        if o is None:
            continue
        if o.title != n.title:
            out.append(f"Renamed section “{o.title}” → “{n.title}”")
        title = n.title
        # side <-> main is invisible in a one-column layout
        if o.zone != n.zone and not (one_column(new.layoutId) and in_body(o.zone) and in_body(n.zone)):
            if n.zone is None:
                out.append(f"Removed “{title}” from the CV")
            elif o.zone is None:
                out.append(f"Restored “{title}” to the CV")
            else:
                out.append(f"Moved “{title}” to {_zone_label(new.layoutId, n.zone)}")
        if o.icon != n.icon:
            out.append(f"Changed the icon of “{title}”")
        if o.kind == "text" and n.kind == "text" and o.text != n.text:
            out.append(f"Edited the text of “{title}”")
        if o.kind == "entries" and n.kind == "entries" and o.job != n.job:
            out.append(f"Changed the title format of “{title}”")

        if o.kind == n.kind and o.kind in ("entries", "levels", "links"):
            oi = {i.id: i for i in _items(o)}
            ni = {i.id: i for i in _items(n)}
            for iid, it in ni.items():
                if iid not in oi:
                    out.append(f"Added “{_item_label(n, it)}” to “{title}”")
            for iid, it in oi.items():
                if iid not in ni:
                    out.append(f"Removed “{_item_label(o, it)}” from “{title}”")
            for iid, it in ni.items():
                if iid in oi:
                    fields = _changed_fields(oi[iid], it)
                    if fields:
                        out.append(f"Edited “{_item_label(n, it)}” in “{title}” ({', '.join(fields)})")
            common_old = [i for i in oi if i in ni]
            common_new = [i for i in ni if i in oi]
            if common_old != common_new:
                out.append(f"Reordered the items in “{title}”")

    # Section order within the CV (only among sections present in both and shown).
    column = one_column(new.layoutId)
    before = body_sections(old) if column else [s for s in old.sections if s.zone is not None]
    after = body_sections(new) if column else [s for s in new.sections if s.zone is not None]
    shown_old = [s.id for s in before if s.id in news and news[s.id].zone is not None]
    shown_new = [s.id for s in after if s.id in olds and olds[s.id].zone is not None]
    if sorted(shown_old) == sorted(shown_new) and shown_old != shown_new:
        # Moves between columns are already reported above; report order changes only when everything stayed put.
        if column or all(olds[i].zone == news[i].zone for i in shown_old):
            out.append("Reordered the sections")
    return out


def _text(value: Any) -> str:
    if isinstance(value, list):
        return "\n".join(f"• {v}" for v in value)
    if isinstance(value, bool):
        return "Yes" if value else "No"
    return "" if value is None else str(value)


_FIELD_NAMES = {"firstName": "First name", "lastName": "Last name", "birthDate": "Birth date", "birthPlace": "Birth place", "job": "Job title format", "url": "URL"}


def _name(key: str) -> str:
    return _FIELD_NAMES.get(key, key.capitalize())


def _fields(r: Resume) -> dict[tuple[str, ...], tuple[str, str]]:
    """Every visible value of a CV as key -> (label, text), keyed by ids so two versions line up."""
    out: dict[tuple[str, ...], tuple[str, str]] = {("layout",): ("Layout", get_layout(r.layoutId).name)}
    basics = r.basics.model_dump()
    basics.update(basics.pop("address", {}))
    for k, v in basics.items():
        out[("basics", k)] = (_name(k), _text(v))
    for s in r.sections:
        data = s.model_dump(exclude={"id", "kind", "items", "zone"})
        for k, v in data.items():
            out[(s.id, k)] = (f"{s.title} · {_name(k)}", _text(v))
        out[(s.id, "zone")] = (f"{s.title} · Column", _zone_label(r.layoutId, s.zone) if s.zone else "Not shown")
        for it in _items(s):
            for k, v in it.model_dump(exclude={"id"}).items():
                out[(s.id, it.id, k)] = (f"{s.title} · {_item_label(s, it)} · {_name(k)}", _text(v))
    return out


def _orders(r: Resume) -> dict[str, tuple[str, dict[str, str]]]:
    """The ordered things of a CV: the shown sections, and the items of each section."""
    out = {"": ("Section order", {s.id: s.title for s in r.sections if s.zone is not None})}
    for s in r.sections:
        out[s.id] = (f"{s.title} · Order", {i.id: _item_label(s, i) for i in _items(s)})
    return out


def field_changes(old: Resume, new: Resume) -> list[dict[str, str]]:
    """The full before and after text of everything that differs, so a person can read a change before accepting it."""
    a, b = _fields(old), _fields(new)
    out: list[dict[str, str]] = []
    for key in {**a, **b}:  # old order first, then what is new
        before, after = a.get(key, ("", ""))[1], b.get(key, ("", ""))[1]
        if before != after:
            out.append({"label": (b.get(key) or a[key])[0], "before": before, "after": after})
    orders = _orders(old)
    for key, (label, now) in _orders(new).items():
        was = orders.get(key, ("", {}))[1]
        if [i for i in was if i in now] != [i for i in now if i in was]:
            out.append({"label": label, "before": _text(list(was.values())), "after": _text(list(now.values()))})
    return out
