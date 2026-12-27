"""Shared site theming helpers for jameshwade.com (Python: matplotlib + great_tables).

Single source of truth: ``_brand.yml`` at the project root.
Provides light ("Daylight Survey") and dark ("Star Chart Night") tokens,
seamless-on-page matplotlib styling, dual-mode figure export for Quarto's
``.light-content`` / ``.dark-content``, and booktabs styling for
``great_tables``.
"""

from __future__ import annotations

from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
import re
from typing import Callable, Iterable, Mapping, Sequence


def find_brand_yml(path: str | Path | None = None) -> Path:
    """Locate ``_brand.yml`` by walking upward from the current directory."""
    if path is not None:
        p = Path(path).expanduser().resolve()
        if not p.is_file():
            raise FileNotFoundError(f"Could not find brand file at: {p}")
        return p

    cur = Path.cwd().resolve()
    for directory in (cur, *cur.parents):
        candidate = directory / "_brand.yml"
        if candidate.is_file():
            return candidate
    raise FileNotFoundError("Could not locate `_brand.yml` in cwd or any parent directory.")


def _parse_brand_minimal(text: str) -> dict:
    """Zero-dependency fallback parser for `_brand.yml` color.palette & typography."""
    palette: dict[str, str] = {}
    in_palette = False
    palette_indent = 0
    for raw in text.splitlines():
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        indent = len(raw) - len(raw.lstrip())
        stripped = raw.strip()
        if stripped == "palette:":
            in_palette = True
            palette_indent = indent
            continue
        if in_palette:
            if indent <= palette_indent:
                in_palette = False
            else:
                m = re.match(r'^([A-Za-z0-9_-]+):\s*(?:"([^"]+)"|\'([^\']+)\'|([^\s#]+))', stripped)
                if m:
                    val = m.group(2) or m.group(3) or m.group(4) or ""
                    palette[m.group(1)] = val.strip()
    return {
        "color": {"palette": palette},
        "typography": {
            "base": {"family": "Newsreader"},
            "headings": {"family": "National Park"},
            "monospace": {"family": "JetBrains Mono"},
        },
    }


def load_brand(path: str | Path | None = None) -> dict:
    """Read ``_brand.yml`` using PyYAML if installed, else a minimal parser."""
    brand_path = find_brand_yml(path)
    text = brand_path.read_text(encoding="utf-8")
    try:
        import yaml  # type: ignore

        return yaml.safe_load(text)
    except ImportError:
        return _parse_brand_minimal(text)


def _resolve_color(val: str, palette: Mapping[str, str]) -> str:
    seen: set[str] = set()
    while isinstance(val, str) and val in palette and val not in seen:
        seen.add(val)
        val = palette[val]
    return val


@dataclass(frozen=True)
class SiteTokens:
    """Resolved color and typography tokens for one color mode."""

    mode: str
    bg: str
    paper: str
    tint: str
    tint_soft: str
    ink: str
    ink_soft: str
    ink_faint: str
    border: str
    border_soft: str
    border_ink: str
    grid: str
    dash: str
    pine: str
    copper: str
    ochre: str
    lake: str
    plum: str
    primary: str
    secondary: str
    info: str
    warning: str
    font_heading: tuple[str, ...]
    font_body: tuple[str, ...]
    font_ui: tuple[str, ...]
    font_mono: tuple[str, ...]

    def color_map(self, mapping: Mapping[str, str]) -> dict[str, str]:
        """Map data labels to semantic ink names (e.g. ``{'Jev': 'pine'}``)."""
        named = {
            "pine": self.pine,
            "lake": self.lake,
            "copper": self.copper,
            "plum": self.plum,
            "ochre": self.ochre,
            "primary": self.primary,
            "secondary": self.secondary,
            "info": self.info,
            "warning": self.warning,
        }
        return {k: named.get(v, v) for k, v in mapping.items()}


def site_tokens(mode: str = "light", path: str | Path | None = None) -> SiteTokens:
    """Resolve Daylight Survey (``light``) or Star Chart Night (``dark``) tokens."""
    if mode not in ("light", "dark"):
        raise ValueError(f"mode must be 'light' or 'dark', got {mode!r}")

    brand = load_brand(path)
    pal: dict[str, str] = brand.get("color", {}).get("palette", {})
    col = lambda name: _resolve_color(name, pal)

    typo = brand.get("typography", {})
    heading_fam = typo.get("headings", {}).get("family", "National Park")
    body_fam = typo.get("base", {}).get("family", "Newsreader")
    mono_fam = typo.get("monospace", {}).get("family", "JetBrains Mono")

    font_heading = (heading_fam, "Avenir Next", "Helvetica Neue", "DejaVu Sans")
    font_body = (body_fam, "Newsreader", "Iowan Old Style", "Georgia", "DejaVu Serif")
    font_ui = font_heading
    font_mono = (mono_fam, "JetBrains Mono", "SF Mono", "Menlo", "DejaVu Sans Mono")

    if mode == "light":
        return SiteTokens(
            mode="light",
            bg=col("vellum"),
            paper=col("paper"),
            tint=col("parchment-tint"),
            tint_soft=col("parchment-soft"),
            ink=col("ink-slate"),
            ink_soft=col("ink-soft"),
            ink_faint=col("ink-faint"),
            border=col("border"),
            border_soft=col("border-soft"),
            border_ink=col("border-ink"),
            grid=col("border-soft"),
            dash=col("border"),
            pine=col("pine"),
            copper=col("copper"),
            ochre=col("ochre"),
            lake=col("lake"),
            plum=col("plum"),
            primary=col("pine"),
            secondary=col("copper"),
            info=col("lake"),
            warning=col("ochre"),
            font_heading=font_heading,
            font_body=font_body,
            font_ui=font_ui,
            font_mono=font_mono,
        )

    return SiteTokens(
        mode="dark",
        bg=col("midnight"),
        paper=col("night-paper"),
        tint=col("night-tint"),
        tint_soft=col("night-soft"),
        ink=col("starlight"),
        ink_soft=col("starlight-soft"),
        ink_faint=col("starlight-faint"),
        border=col("night-border"),
        border_soft=col("night-border-soft"),
        border_ink=col("night-border-ink"),
        grid=col("night-border-soft"),
        dash=col("night-border-ink"),
        pine=col("aurora"),
        copper=col("coral"),
        ochre=col("amber"),
        lake=col("bay"),
        plum=col("orchid"),
        primary=col("aurora"),
        secondary=col("coral"),
        info=col("bay"),
        warning=col("amber"),
        font_heading=font_heading,
        font_body=font_body,
        font_ui=font_ui,
        font_mono=font_mono,
    )


def site_palette(
    mode: str = "light",
    n: int | None = None,
    mapping: Mapping[str, str] | None = None,
    path: str | Path | None = None,
) -> list[str] | dict[str, str]:
    """Return the 5-color geological ink palette for light or dark mode."""
    tk = site_tokens(mode, path=path)
    if mapping is not None:
        return tk.color_map(mapping)
    colors = [tk.pine, tk.lake, tk.copper, tk.plum, tk.ochre]
    return colors[:n] if n is not None else colors


def matplotlib_rc(
    mode: str = "light",
    surface: str = "seamless",
    grid: str = "xy",
    base_size: float = 11.0,
    path: str | Path | None = None,
) -> dict:
    """Build a matplotlib ``rcParams`` dict backed by ``_brand.yml``."""
    from cycler import cycler

    tk = site_tokens(mode, path=path)
    bg = tk.bg if surface == "seamless" else tk.paper

    grid_axis = grid if grid in ("both", "x", "y") else ("both" if grid == "xy" else None)

    return {
        "figure.facecolor": bg,
        "figure.edgecolor": tk.border if surface == "plate" else bg,
        "savefig.facecolor": bg,
        "savefig.edgecolor": tk.border if surface == "plate" else bg,
        "axes.facecolor": bg,
        "axes.edgecolor": tk.border,
        "axes.linewidth": 0.7,
        "axes.spines.top": False,
        "axes.spines.right": False,
        "axes.spines.left": False,
        "axes.spines.bottom": False,
        "axes.grid": grid_axis is not None,
        "axes.grid.axis": grid_axis or "both",
        "axes.axisbelow": True,
        "axes.labelcolor": tk.ink,
        "axes.labelsize": base_size * 0.92,
        "axes.labelweight": "bold",
        "axes.labelpad": 8.0,
        "axes.titlecolor": tk.ink,
        "axes.titlesize": base_size * 1.24,
        "axes.titleweight": "bold",
        "axes.titlelocation": "left",
        "axes.titlepad": 12.0,
        "axes.prop_cycle": cycler(color=[tk.pine, tk.lake, tk.copper, tk.plum, tk.ochre]),
        "grid.color": tk.grid,
        "grid.linewidth": 0.65,
        "grid.linestyle": "-",
        "text.color": tk.ink,
        "font.size": base_size,
        "font.family": "sans-serif",
        "font.sans-serif": list(tk.font_ui),
        "font.serif": list(tk.font_body),
        "font.monospace": list(tk.font_mono),
        "xtick.color": tk.ink_faint,
        "ytick.color": tk.ink_faint,
        "xtick.labelsize": base_size * 0.84,
        "ytick.labelsize": base_size * 0.84,
        "xtick.major.size": 0,
        "ytick.major.size": 0,
        "xtick.major.pad": 6,
        "ytick.major.pad": 6,
        "legend.frameon": False,
        "legend.facecolor": bg,
        "legend.labelcolor": tk.ink_soft,
        "legend.fontsize": base_size * 0.86,
    }


@contextmanager
def site_style(
    mode: str = "light",
    surface: str = "seamless",
    grid: str = "xy",
    base_size: float = 11.0,
    path: str | Path | None = None,
):
    """Context manager applying the site's matplotlib styling."""
    import matplotlib.pyplot as plt

    rc = matplotlib_rc(mode=mode, surface=surface, grid=grid, base_size=base_size, path=path)
    with plt.rc_context(rc):
        yield site_tokens(mode, path=path)


def style_axes(
    ax,
    mode: str = "light",
    title: str | None = None,
    subtitle: str | None = None,
    caption: str | None = None,
    path: str | Path | None = None,
):
    """Add the title, subtitle, and caption in the site's type."""
    tk = site_tokens(mode, path=path)
    fig = ax.get_figure()

    if title:
        ax.set_title(
            title,
            loc="left",
            fontfamily=list(tk.font_heading),
            fontweight="bold",
            color=tk.ink,
            pad=22 if subtitle else 12,
        )
    if subtitle:
        ax.text(
            0.0,
            1.02,
            subtitle,
            transform=ax.transAxes,
            ha="left",
            va="bottom",
            fontsize=10.0,
            color=tk.ink_soft,
        )
    if caption and fig is not None:
        fig.text(
            0.98,
            0.015,
            caption,
            ha="right",
            va="bottom",
            fontsize=8.5,
            color=tk.ink_faint,
        )
    return ax


def save_site_figure(
    plot_fn: Callable[[str, SiteTokens], object],
    path: str | Path,
    modes: Sequence[str] = ("light", "dark"),
    surface: str = "seamless",
    grid: str = "xy",
    dpi: int = 240,
    brand_path: str | Path | None = None,
    **savefig_kwargs,
) -> dict[str, Path]:
    """Save paired ``<stem>-light.<ext>`` and ``<stem>-dark.<ext>`` figures."""
    import matplotlib.pyplot as plt

    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    suffix = target.suffix or ".png"
    stem = target.with_suffix("")

    written: dict[str, Path] = {}
    for mode in modes:
        with site_style(mode=mode, surface=surface, grid=grid, path=brand_path) as tk:
            fig = plot_fn(mode, tk)
            out = Path(f"{stem}-{mode}{suffix}")
            bg = tk.bg if surface == "seamless" else tk.paper
            opts = {"dpi": dpi, "facecolor": bg, "bbox_inches": "tight", **savefig_kwargs}
            fig.savefig(out, **opts)
            plt.close(fig)
            written[mode] = out

    return written


def style_great_table(
    gt_tbl,
    mode: str = "light",
    adaptive: bool = True,
    path: str | Path | None = None,
):
    """Apply the site's booktabs styling to a ``great_tables.GT`` object.

    When ``adaptive=True`` (default for Quarto HTML), leaves the table surface
    transparent so ``assets/site.css`` adapts automatically between Daylight
    Survey and Star Chart Night.
    """
    from great_tables import google_font

    tk = site_tokens(mode, path=path)
    tbl_bg = "transparent" if adaptive else tk.bg
    head_bg = "transparent" if adaptive else tk.tint_soft

    return (
        gt_tbl.opt_table_font(font=[google_font(tk.font_heading[0]), "sans-serif"])
        .opt_align_table_header(align="left")
        .tab_options(
            table_width="100%",
            table_background_color=tbl_bg,
            table_font_color=tk.ink,
            table_font_size="14.5px",
            table_border_top_style="solid",
            table_border_top_width="2px",
            table_border_top_color=tk.border_ink,
            table_border_bottom_style="solid",
            table_border_bottom_width="2px",
            table_border_bottom_color=tk.border_ink,
            heading_background_color=tbl_bg,
            heading_title_font_size="18px",
            heading_title_font_weight="bold",
            heading_subtitle_font_size="13.5px",
            heading_border_bottom_style="none",
            column_labels_background_color=head_bg,
            column_labels_font_weight="bold",
            column_labels_font_size="12.5px",
            column_labels_border_top_style="solid",
            column_labels_border_top_width="1.5px",
            column_labels_border_top_color=tk.border_ink,
            column_labels_border_bottom_style="solid",
            column_labels_border_bottom_width="1.5px",
            column_labels_border_bottom_color=tk.border_ink,
            table_body_hlines_style="solid",
            table_body_hlines_width="1px",
            table_body_hlines_color=tk.border_soft,
            table_body_border_top_style="none",
            table_body_border_bottom_style="none",
            data_row_padding="9px",
            source_notes_font_size="12px",
        )
    )
