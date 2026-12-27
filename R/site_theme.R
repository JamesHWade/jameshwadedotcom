# Shared site theming helpers for jameshwade.com (R: ggplot2 + gt)
#
# Single source of truth: `_brand.yml` at the project root.
# Provides light ("Daylight Survey") and dark ("Star Chart Night") tokens,
# seamless-on-page ggplot2 themes, discrete color/fill scales, dual-mode
# figure export, and booktabs styling for {gt} tables.

#' Locate `_brand.yml` by walking upward from the working directory
find_brand_yml <- function(path = NULL) {
  if (!is.null(path)) {
    if (!file.exists(path)) {
      stop("Could not find brand file at: ", path, call. = FALSE)
    }
    return(normalizePath(path, winslash = "/", mustWork = TRUE))
  }

  dir <- normalizePath(getwd(), winslash = "/", mustWork = TRUE)
  repeat {
    candidate <- file.path(dir, "_brand.yml")
    if (file.exists(candidate)) {
      return(candidate)
    }
    parent <- dirname(dir)
    if (identical(parent, dir)) {
      stop(
        "Could not locate `_brand.yml` in working directory or any parent.",
        call. = FALSE
      )
    }
    dir <- parent
  }
}

#' Read `_brand.yml` as a parsed list
read_site_brand <- function(path = NULL) {
  brand_path <- find_brand_yml(path)
  if (!requireNamespace("yaml", quietly = TRUE)) {
    stop("Package `yaml` is required to read `_brand.yml`.", call. = FALSE)
  }
  yaml::read_yaml(brand_path)
}

# Resolve a palette alias or hex value recursively
.resolve_brand_color <- function(val, palette) {
  seen <- character()
  while (
    is.character(val) &&
      length(val) == 1L &&
      val %in% names(palette) &&
      !(val %in% seen)
  ) {
    seen <- c(seen, val)
    val <- palette[[val]]
  }
  val
}

# The web font for headings and labels, as named in `_brand.yml`. Tables ask the
# browser for it, so it doesn't matter whether it is installed here.
site_heading_family <- function(path = NULL) {
  read_site_brand(path)$typography$headings$family %||% "National Park"
}

# Pick the best available font family for a given role without failing offline
site_font_family <- function(
  role = c("heading", "body", "ui", "mono"),
  path = NULL
) {
  role <- match.arg(role)
  brand <- read_site_brand(path)

  preferred <- switch(
    role,
    heading = site_heading_family(path),
    body = brand$typography$base$family %||% "Newsreader",
    ui = site_heading_family(path),
    mono = brand$typography$monospace$family %||% "JetBrains Mono"
  )

  fallbacks <- switch(
    role,
    heading = c(preferred, "Avenir Next", "Helvetica Neue", "sans"),
    body = c(preferred, "Newsreader", "Iowan Old Style", "Georgia", "serif"),
    ui = c(preferred, "Avenir Next", "Helvetica Neue", "sans"),
    mono = c(preferred, "JetBrains Mono", "SF Mono", "Menlo", "mono")
  )
  fallbacks <- unique(fallbacks)

  # Check showtext/sysfonts first if active
  if (requireNamespace("sysfonts", quietly = TRUE)) {
    loaded <- sysfonts::font_families()
    hit <- intersect(fallbacks, loaded)
    if (length(hit) > 0L) {
      return(hit[[1L]])
    }
  }

  # Check systemfonts next (used by ragg and svglite)
  if (requireNamespace("systemfonts", quietly = TRUE)) {
    installed <- unique(systemfonts::system_fonts()$family)
    hit <- intersect(fallbacks, installed)
    if (length(hit) > 0L) {
      return(hit[[1L]])
    }
  }

  tail(fallbacks, 1L)
}

#' Register brand Google Fonts for plotting when offline/local copies are absent
#'
#' Tries `systemfonts::require_font()` first (works natively with `ragg` and
#' `svglite`), then `sysfonts::font_add_google()` + `showtext::showtext_auto()`.
#' Safe to call unconditionally; silently falls back to system fonts if offline.
register_site_fonts <- function(path = NULL, quiet = TRUE) {
  brand <- read_site_brand(path)
  families <- vapply(
    brand$typography$fonts %||% list(),
    function(f) f$family %||% "",
    character(1L)
  )
  families <- unique(families[nzchar(families)])

  if (requireNamespace("systemfonts", quietly = TRUE)) {
    installed <- unique(systemfonts::system_fonts()$family)
    missing <- setdiff(families, installed)
    if (
      length(missing) > 0L &&
        exists("require_font", envir = asNamespace("systemfonts"))
    ) {
      for (fam in missing) {
        tryCatch(
          systemfonts::require_font(fam, verbose = !quiet),
          error = function(e) NULL
        )
      }
      return(invisible(TRUE))
    }
    if (length(missing) == 0L) {
      return(invisible(TRUE))
    }
  }

  if (
    requireNamespace("sysfonts", quietly = TRUE) &&
      requireNamespace("showtext", quietly = TRUE)
  ) {
    loaded <- sysfonts::font_families()
    for (fam in setdiff(families, loaded)) {
      tryCatch(
        sysfonts::font_add_google(fam, fam),
        error = function(e) NULL
      )
    }
    showtext::showtext_auto()
  }

  invisible(TRUE)
}

#' Resolve light or dark design tokens directly from `_brand.yml`
site_tokens <- function(mode = c("light", "dark"), path = NULL) {
  mode <- match.arg(mode)
  brand <- read_site_brand(path)
  pal <- brand$color$palette
  col <- function(name) .resolve_brand_color(name, pal)

  if (mode == "light") {
    list(
      mode = "light",
      bg = col("vellum"),
      paper = col("paper"),
      tint = col("parchment-tint"),
      tint_soft = col("parchment-soft"),
      ink = col("ink-slate"),
      ink_soft = col("ink-soft"),
      ink_faint = col("ink-faint"),
      border = col("border"),
      border_soft = col("border-soft"),
      border_ink = col("border-ink"),
      grid = col("border-soft"),
      dash = col("border"),
      pine = col("pine"),
      copper = col("copper"),
      ochre = col("ochre"),
      lake = col("lake"),
      plum = col("plum"),
      primary = col(brand$color$primary$light %||% "pine"),
      secondary = col(brand$color$secondary$light %||% "copper"),
      info = col(brand$color$info$light %||% "lake"),
      warning = col(brand$color$warning$light %||% "ochre"),
      font_heading = site_font_family("heading", path),
      font_body = site_font_family("body", path),
      font_ui = site_font_family("ui", path),
      font_mono = site_font_family("mono", path)
    )
  } else {
    list(
      mode = "dark",
      bg = col("midnight"),
      paper = col("night-paper"),
      tint = col("night-tint"),
      tint_soft = col("night-soft"),
      ink = col("starlight"),
      ink_soft = col("starlight-soft"),
      ink_faint = col("starlight-faint"),
      border = col("night-border"),
      border_soft = col("night-border-soft"),
      border_ink = col("night-border-ink"),
      grid = col("night-border-soft"),
      dash = col("night-border-ink"),
      pine = col("aurora"),
      copper = col("coral"),
      ochre = col("amber"),
      lake = col("bay"),
      plum = col("orchid"),
      primary = col(brand$color$primary$dark %||% "aurora"),
      secondary = col(brand$color$secondary$dark %||% "coral"),
      info = col(brand$color$info$dark %||% "bay"),
      warning = col(brand$color$warning$dark %||% "amber"),
      font_heading = site_font_family("heading", path),
      font_body = site_font_family("body", path),
      font_ui = site_font_family("ui", path),
      font_mono = site_font_family("mono", path)
    )
  }
}

#' Return the 5-color geological ink palette for light or dark mode
#'
#' @param mode `"light"` (Daylight Survey) or `"dark"` (Star Chart Night).
#' @param n Optional number of colors to return (1-5).
#' @param map Optional named character vector mapping data labels to semantic
#'   token names (e.g., `c("Jev" = "pine", "Base Haiku" = "lake")`).
site_palette <- function(
  mode = c("light", "dark"),
  n = NULL,
  map = NULL,
  path = NULL
) {
  mode <- match.arg(mode)
  tk <- site_tokens(mode, path = path)
  base_pal <- c(
    pine = tk$pine,
    lake = tk$lake,
    copper = tk$copper,
    plum = tk$plum,
    ochre = tk$ochre
  )

  if (!is.null(map)) {
    resolved <- vapply(
      map,
      function(v) {
        if (v %in% names(base_pal)) base_pal[[v]] else v
      },
      character(1L)
    )
    names(resolved) <- names(map)
    return(resolved)
  }

  if (!is.null(n)) {
    return(unname(base_pal[seq_len(min(n, length(base_pal)))]))
  }

  unname(base_pal)
}

#' Site ggplot2 theme backed by `_brand.yml`
#'
#' Defaults to `surface = "seamless"`, matching the article page background
#' (`vellum` in light mode, `midnight` in dark mode) with no outer frame.
theme_site <- function(
  mode = c("light", "dark"),
  base_size = 12,
  surface = c("seamless", "plate"),
  grid = c("xy", "y", "x", "none"),
  path = NULL
) {
  if (!requireNamespace("ggplot2", quietly = TRUE)) {
    stop("Package `ggplot2` is required for `theme_site()`.", call. = FALSE)
  }

  mode <- match.arg(mode)
  surface <- match.arg(surface)
  grid <- match.arg(grid)
  tk <- site_tokens(mode, path = path)

  bg_fill <- if (surface == "seamless") tk$bg else tk$paper
  plot_border <- if (surface == "plate") {
    ggplot2::element_rect(fill = bg_fill, color = tk$border, linewidth = 0.55)
  } else {
    ggplot2::element_rect(fill = bg_fill, color = NA)
  }

  grid_line <- ggplot2::element_line(color = tk$grid, linewidth = 0.45)
  grid_x <- if (grid %in% c("xy", "x")) grid_line else ggplot2::element_blank()
  grid_y <- if (grid %in% c("xy", "y")) grid_line else ggplot2::element_blank()

  ggplot2::theme_minimal(base_size = base_size, base_family = tk$font_ui) +
    ggplot2::theme(
      plot.background = plot_border,
      panel.background = ggplot2::element_rect(fill = bg_fill, color = NA),
      panel.grid.major.x = grid_x,
      panel.grid.major.y = grid_y,
      panel.grid.minor = ggplot2::element_blank(),
      text = ggplot2::element_text(color = tk$ink, family = tk$font_ui),
      plot.title = ggplot2::element_text(
        family = tk$font_heading,
        face = "bold",
        size = ggplot2::rel(1.22),
        color = tk$ink,
        hjust = 0,
        margin = ggplot2::margin(b = 4)
      ),
      plot.subtitle = ggplot2::element_text(
        family = tk$font_ui,
        size = ggplot2::rel(0.9),
        color = tk$ink_soft,
        hjust = 0,
        margin = ggplot2::margin(b = 12)
      ),
      plot.caption = ggplot2::element_text(
        family = tk$font_ui,
        size = ggplot2::rel(0.76),
        color = tk$ink_faint,
        hjust = 1,
        margin = ggplot2::margin(t = 10)
      ),
      plot.title.position = "plot",
      plot.caption.position = "plot",
      axis.title = ggplot2::element_text(
        family = tk$font_ui,
        face = "bold",
        size = ggplot2::rel(0.88),
        color = tk$ink
      ),
      axis.title.x = ggplot2::element_text(margin = ggplot2::margin(t = 9)),
      axis.title.y = ggplot2::element_text(margin = ggplot2::margin(r = 9)),
      axis.text = ggplot2::element_text(
        family = tk$font_ui,
        size = ggplot2::rel(0.86),
        color = tk$ink_faint
      ),
      axis.ticks = ggplot2::element_blank(),
      legend.background = ggplot2::element_rect(fill = bg_fill, color = NA),
      legend.key = ggplot2::element_rect(fill = bg_fill, color = NA),
      legend.title = ggplot2::element_text(
        family = tk$font_ui,
        face = "bold",
        size = ggplot2::rel(0.85),
        color = tk$ink
      ),
      legend.text = ggplot2::element_text(
        family = tk$font_ui,
        size = ggplot2::rel(0.84),
        color = tk$ink_soft
      ),
      strip.text = ggplot2::element_text(
        family = tk$font_ui,
        face = "bold",
        size = ggplot2::rel(0.86),
        color = tk$ink,
        hjust = 0
      ),
      plot.margin = ggplot2::margin(14, 16, 10, 12)
    )
}

#' Discrete color scale mapped to `_brand.yml` geological inks
scale_color_site <- function(
  mode = c("light", "dark"),
  map = NULL,
  path = NULL,
  ...
) {
  mode <- match.arg(mode)
  ggplot2::scale_color_manual(
    values = site_palette(mode, map = map, path = path),
    ...
  )
}

#' Discrete fill scale mapped to `_brand.yml` geological inks
scale_fill_site <- function(
  mode = c("light", "dark"),
  map = NULL,
  path = NULL,
  ...
) {
  mode <- match.arg(mode)
  ggplot2::scale_fill_manual(
    values = site_palette(mode, map = map, path = path),
    ...
  )
}

#' Save paired light and dark seamless figures for Quarto `.light-content`/`.dark-content`
#'
#' @param plot_fn Function `function(mode, tokens)` returning a ggplot object
#'   (or `function(mode)` accepting a single argument).
#' @param path Base output path (e.g., `"posts/images/my-plot.png"`). Produces
#'   `posts/images/my-plot-light.png` and `posts/images/my-plot-dark.png`.
save_site_plot <- function(
  plot_fn,
  path,
  width = 7.5,
  height = 4.5,
  dpi = 240,
  modes = c("light", "dark"),
  surface = c("seamless", "plate"),
  brand_path = NULL,
  ...
) {
  surface <- match.arg(surface)
  register_site_fonts(brand_path)

  ext <- tools::file_ext(path)
  if (!nzchar(ext)) {
    ext <- "png"
  }
  stem <- sub(paste0("\\.", ext, "$"), "", path)
  dir.create(dirname(path), recursive = TRUE, showWarnings = FALSE)

  use_ragg <- identical(tolower(ext), "png") &&
    requireNamespace("ragg", quietly = TRUE)
  out_paths <- character(length(modes))
  names(out_paths) <- modes

  n_args <- length(formals(plot_fn))

  for (m in modes) {
    tk <- site_tokens(m, path = brand_path)
    bg <- if (surface == "seamless") tk$bg else tk$paper
    p <- if (n_args >= 2L) plot_fn(m, tk) else plot_fn(m)
    out_file <- paste0(stem, "-", m, ".", ext)

    if (use_ragg) {
      ggplot2::ggsave(
        filename = out_file,
        plot = p,
        width = width,
        height = height,
        dpi = dpi,
        bg = bg,
        device = ragg::agg_png,
        ...
      )
    } else {
      ggplot2::ggsave(
        filename = out_file,
        plot = p,
        width = width,
        height = height,
        dpi = dpi,
        bg = bg,
        ...
      )
    }
    out_paths[[m]] <- out_file
  }

  invisible(out_paths)
}

#' Booktabs theme for `{gt}` tables backed by `_brand.yml`
#'
#' When `adaptive = TRUE` (default for Quarto HTML), sets transparent table
#' surfaces so `assets/site.css` switches seamlessly between Daylight Survey
#' and Star Chart Night. Set `adaptive = FALSE` for standalone PNG/PDF exports.
gt_theme_site <- function(
  data,
  mode = c("light", "dark"),
  adaptive = TRUE,
  path = NULL
) {
  if (!requireNamespace("gt", quietly = TRUE)) {
    stop("Package `gt` is required for `gt_theme_site()`.", call. = FALSE)
  }

  mode <- match.arg(mode)
  tk <- site_tokens(mode, path = path)

  tbl_bg <- if (adaptive) "transparent" else tk$bg
  head_bg <- if (adaptive) "transparent" else tk$tint_soft

  data |>
    gt::opt_table_font(
      font = list(
        gt::google_font(site_heading_family(path)),
        gt::default_fonts()
      )
    ) |>
    gt::opt_align_table_header(align = "left") |>
    gt::tab_options(
      table.width = gt::pct(100),
      table.background.color = tbl_bg,
      table.font.color = tk$ink,
      table.font.size = gt::px(14.5),
      table.border.top.style = "solid",
      table.border.top.width = gt::px(2),
      table.border.top.color = tk$border_ink,
      table.border.bottom.style = "solid",
      table.border.bottom.width = gt::px(2),
      table.border.bottom.color = tk$border_ink,
      heading.background.color = tbl_bg,
      heading.title.font.size = gt::px(18),
      heading.title.font.weight = "bold",
      heading.subtitle.font.size = gt::px(13.5),
      heading.border.bottom.style = "none",
      column_labels.background.color = head_bg,
      column_labels.font.weight = "bold",
      column_labels.font.size = gt::px(12.5),
      column_labels.border.top.style = "solid",
      column_labels.border.top.width = gt::px(1.5),
      column_labels.border.top.color = tk$border_ink,
      column_labels.border.bottom.style = "solid",
      column_labels.border.bottom.width = gt::px(1.5),
      column_labels.border.bottom.color = tk$border_ink,
      table_body.hlines.style = "solid",
      table_body.hlines.width = gt::px(1),
      table_body.hlines.color = tk$border_soft,
      table_body.border.top.style = "none",
      table_body.border.bottom.style = "none",
      data_row.padding = gt::px(9),
      source_notes.font.size = gt::px(12),
      source_notes.border.bottom.style = "none",
      footnotes.font.size = gt::px(12),
      footnotes.border.bottom.style = "none"
    ) |>
    gt::tab_style(
      style = gt::cell_text(
        font = list(gt::google_font(site_heading_family(path)), "sans-serif"),
        weight = "bold",
        color = tk$ink
      ),
      locations = gt::cells_title(groups = "title")
    ) |>
    gt::tab_style(
      style = gt::cell_text(color = tk$ink_soft),
      locations = gt::cells_title(groups = "subtitle")
    )
}

`%||%` <- function(x, y) if (is.null(x)) y else x
