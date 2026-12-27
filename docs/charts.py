"""Draws the readme's charts from the tables in docs/calibration.md and
docs/humanness.md. Run from the repository root:

    python3 docs/charts.py

Writes docs/img/<chart>-{light,dark}.svg and prints the text that stands in for each
chart, for its `alt`.
"""

import re
from html import escape
from pathlib import Path

DOCS = Path(__file__).resolve().parent
WIDTH = 600
THEMES = {
    "light": {"page": "#ffffff", "ink": "#1f2328", "muted": "#59636e", "line": "#d1d9e0",
              "ours": "#4d8a34", "other": "#7d8793", "miss": "#b8328a"},
    "dark": {"page": "#0d1117", "ink": "#f0f6fc", "muted": "#9198a1", "line": "#3d444d",
             "ours": "#5f9e40", "other": "#7d8590", "miss": "#cf57a5"},
}


def rows(page):
    """The cells of every table row in a page of the docs."""
    lines = (DOCS / page).read_text().splitlines()
    return [[cell.strip() for cell in line.strip("| ").split("|")]
            for line in lines if line.startswith("|")]


def percent(share):
    """A share rounded half up, as people do."""
    return f"{int(share + 0.5)}%"


def text(x, y, content, color, size=14, weight=400, anchor="start"):
    return (
        f'<text x="{x:.1f}" y="{y:.1f}" fill="{color}" font-size="{size}"'
        f' font-weight="{weight}" text-anchor="{anchor}">{escape(content)}</text>'
    )


def write(chart, draw, spoken):
    for theme, ink in THEMES.items():
        parts, height = draw(ink)
        (DOCS / "img" / f"{chart}-{theme}.svg").write_text(
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{height}"'
            f' viewBox="0 0 {WIDTH} {height}" role="img"'
            ' font-family="-apple-system, BlinkMacSystemFont, \'Segoe UI\', \'Noto Sans\','
            ' Helvetica, Arial, sans-serif">\n'
            f"<title>{escape(spoken)}</title>\n" + "\n".join(parts) + "\n</svg>\n"
        )
    print(f"{chart}: {spoken}\n")


BANDS = [(row[0], float(row[2].strip("%")), float(row[3].strip("%")))
         for row in rows("humanness.md") if re.match(r"\d+–\d+$", row[0])]


def human(ink):
    """The share of positions where the bot picked the person's move, by rating."""
    left, right, top, bottom, highest = 40, 500, 46, 236, 70

    def x(place):
        return left + 24 + place * (right - left - 48) / (len(BANDS) - 1)

    def y(share):
        return bottom - share / highest * (bottom - top)

    parts = [text(0, 17, "how often a bot plays the move a person played", ink["ink"], 16, 600)]
    for share in (0, 20, 40, 60):
        parts.append(text(left - 8, y(share) + 5, f"{share}%", ink["muted"], anchor="end"))
        parts.append(f'<path d="M{left} {y(share):.1f}H{right}" stroke="{ink["line"]}"'
                     + ("" if share == 0 else ' stroke-dasharray="2 5"') + "/>")
    for place, (band, _, _) in enumerate(BANDS):
        parts.append(text(x(place), bottom + 22, band, ink["muted"], 13, anchor="middle"))
    parts.append(text((left + right) / 2, bottom + 44, "rating of the person", ink["muted"],
                      anchor="middle"))
    for column, color, words in ((1, ink["other"], ("stockfish,", "made weaker")),
                                 (2, ink["ours"], ("maia",))):
        points = [(x(place), y(band[column])) for place, band in enumerate(BANDS)]
        path = "L".join(f"{a:.1f} {b:.1f}" for a, b in points)
        parts.append(f'<path d="M{path}" fill="none" stroke="{color}" stroke-width="2.5"'
                     ' stroke-linejoin="round"/>')
        for place, (a, b) in enumerate(points):
            parts.append(f'<circle cx="{a:.1f}" cy="{b:.1f}" r="5" fill="{color}"'
                         f' stroke="{ink["page"]}" stroke-width="2"/>')
            if place in (0, 2, len(points) - 1):
                parts.append(text(a, b - 12, percent(BANDS[place][column]), ink["ink"], 14, 600,
                                  "middle"))
        for line, word in enumerate(words):
            parts.append(text(right + 2, points[-1][1] + 5 + line * 17, word, ink["ink"], 14,
                              600 if column == 2 else 400))
    return parts, bottom + 52


BOTS = []
for row in rows("calibration.md"):
    if len(row) == 6 and row[3].isdigit():
        low, high = map(int, row[5].split(" to "))
        BOTS.append((row[0], int(row[3]), int(row[4]), low, high))
MISSES = [bot for bot in BOTS if not bot[3] <= bot[1] <= bot[4]]


def ladder(ink):
    """Each bot's rating as listed and as its games put it, with the 95% interval."""
    left, right, top, bottom, highest = 44, 590, 78, 378, 3400

    def x(rating):
        return left + rating / highest * (right - left)

    def y(rating):
        return bottom - rating / highest * (bottom - top)

    parts = [
        text(0, 17, "the rating on the label, and the one it earned", ink["ink"], 16, 600),
        f'<circle cx="5" cy="38" r="4.5" fill="{ink["ours"]}"/>',
        text(16, 43, "the two agree", ink["muted"]),
        f'<circle cx="136" cy="38" r="4.5" fill="{ink["miss"]}"/>',
        text(147, 43, "they don't", ink["muted"]),
    ]
    for rating in (0, 1000, 2000, 3000):
        parts.append(text(left - 8, y(rating) + 5, str(rating), ink["muted"], anchor="end"))
        parts.append(f'<path d="M{left} {y(rating):.1f}H{right}" stroke="{ink["line"]}"'
                     + ("" if rating == 0 else ' stroke-dasharray="2 5"') + "/>")
        parts.append(text(x(rating), bottom + 22, str(rating), ink["muted"], anchor="middle"))
    parts.append(text((left + right) / 2, bottom + 44, "on the label", ink["muted"],
                      anchor="middle"))
    parts.append(text(left + 8, top - 6, "in its games", ink["muted"]))
    parts.append(f'<path d="M{x(0):.1f} {y(0):.1f}L{x(highest):.1f} {y(highest):.1f}"'
                 f' stroke="{ink["muted"]}" stroke-opacity=".6"/>')
    for bot in BOTS:
        name, listed, estimate, low, high = bot
        missed = bot in MISSES
        color = ink["miss" if missed else "ours"]
        parts.append(f'<path d="M{x(listed):.1f} {y(low):.1f}V{y(high):.1f}" stroke="{color}"'
                     f' stroke-width="2" stroke-opacity="{0.9 if missed else 0.45}"/>')
        parts.append(f'<circle cx="{x(listed):.1f}" cy="{y(estimate):.1f}" r="4" fill="{color}"'
                     f' stroke="{ink["page"]}" stroke-width="1"/>')
        if missed:
            above = estimate > listed
            parts.append(text(x(listed) + (-8 if above else 9), y(estimate) + (-8 if above else 18),
                              name.lower(), ink["ink"], 14, 600, "end" if above else "start"))
    return parts, bottom + 52


write(
    "human",
    human,
    "how often a bot plays the move a person played in the same position, by the person's rating. "
    + ". ".join(f"{band}: {percent(maia)} with maia, {percent(engine)} with a weakened stockfish"
                for band, engine, maia in BANDS) + ".",
)
write(
    "ladder",
    ladder,
    f"the listed rating of {len(BOTS)} bots against the rating their games gave them. the points "
    f"follow the diagonal from {BOTS[0][1]} to {BOTS[-1][1]}, and {len(BOTS) - len(MISSES)} labels "
    "are inside the 95% interval. the others are "
    + ", ".join(f"{name.lower()}, listed {listed} and measured {estimate}"
                for name, listed, estimate, _, _ in MISSES) + ".",
)
