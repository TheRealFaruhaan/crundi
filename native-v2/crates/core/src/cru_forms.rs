//! Ports CrundiDS.cruForm (app/vendor/crundi-ds.js; redesign-5.md 1.1, D2, D3) and Android's CruForms.clampWidth
//! and dockWhy (voice/CruForms.kt), held by scripts/fixtures/cru-forms.json, the cases the web and Android pass.
//!
//! Cru's form, in order: a phone is the phone form; not docked floats; with the browser drawer open under 1280 wide
//! she floats, "browser" (D2); when the workbench would keep under 420 beside the columns she floats, "browser" with
//! the drawer open and "narrow" with it closed (D3, the Director's ruling of 18 Dec); else she docks. The form asked
//! for is the person's choice and is stored; this is only the form of the moment. Widths are logical pixels.
//!
//! The width stored is not cut to the window before the rule is asked: 560 stored in a window of 1000 floats, and would
//! dock if it were cut to the 518 there is room for. So [`cru_form`] takes it as it was stored and gives the form and the
//! width together, and [`clamp_width`] is for a drag of the splitter alone (webapp-html.js: cruFormNow, cruWidth,
//! cruSplitInit).
//!
//! Left to the caller: while the PC lock is on, Cru floats, with no reason given, before this rule is asked (except on a
//! phone); the web's cruFormNow does it.

/// The docked column: 380 by default, its splitter 320 to 560, and the 6 of a splitter before it.
pub const DOCK_W: f64 = 380.0;
pub const DOCK_MIN: f64 = 320.0;
pub const DOCK_MAX: f64 = 560.0;
pub const SPLIT: f64 = 6.0;
/// What the workbench keeps beside the columns (the drawer's MIN_AREA).
pub const AREA_MIN: f64 = 420.0;
/// The browser drawer's own width by default.
pub const BROWSER_W: f64 = 480.0;
/// Under this, with the drawer open, Cru is the one that floats (D2).
pub const BROWSER_FROM: f64 = 1280.0;
/// A splitter's step by the arrow keys (redesign-8-3.md 6.1: Left and Right by 16, Home back to 380).
pub const KEY_STEP: f64 = 16.0;

/// Cru's three forms (design system, Cru's three forms).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Form {
    Phone,
    #[default]
    Float,
    Dock,
}

impl Form {
    /// The web's word: "phone", "float", "dock".
    pub fn key(self) -> &'static str {
        match self {
            Form::Phone => "phone",
            Form::Float => "float",
            Form::Dock => "dock",
        }
    }
}

/// Why she floats when she was asked to dock.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Why {
    /// As asked.
    #[default]
    None,
    /// The workbench would keep under 420 with the drawer closed.
    Narrow,
    /// The browser drawer is open and she cannot dock beside it.
    Browser,
}

impl Why {
    /// The web's word: "", "narrow", "browser".
    pub fn key(self) -> &'static str {
        match self {
            Why::None => "",
            Why::Narrow => "narrow",
            Why::Browser => "browser",
        }
    }

    /// The dock button's reason while it is unavailable, in the web's words (D2, D3); "" while it is offered.
    pub fn dock_why(self) -> &'static str {
        match self {
            Why::None => "",
            Why::Narrow => "Too narrow to dock",
            Why::Browser => "Too narrow to dock beside the browser",
        }
    }
}

/// What the shell hands the rule. `cru` is the docked width just as it was stored, None when none is; `browser` the
/// drawer's width as it is now, None for its default.
#[derive(Clone, Copy, Debug, Default)]
pub struct FormIn {
    pub width: f64,
    pub phone: bool,
    pub dock: bool,
    pub drawer_open: bool,
    pub rail: f64,
    pub cru: Option<f64>,
    pub browser: Option<f64>,
}

impl FormIn {
    /// What the window keeps for the workbench and Cru: the rail, the drawer with its splitter, and Cru's splitter off.
    fn room(&self) -> f64 {
        let drawer = if self.drawer_open { self.browser.filter(|b| *b > 0.0).unwrap_or(BROWSER_W) + SPLIT } else { 0.0 };
        self.width - self.rail - drawer - SPLIT
    }
}

/// Cru as she is at the moment.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CruForm {
    pub form: Form,
    pub why: Why,
    /// Her column's width while docked; while she is not, the one she would dock with.
    pub width: f64,
}

/// The form of the moment, why, and the docked width (`cruForm`, with the page's cruWidth).
pub fn cru_form(o: &FormIn) -> CruForm {
    // A stored width is read as a whole number; one outside the splitter's range is no width of hers, and is not taken
    // to the nearer end.
    let width = o.cru.map(f64::trunc).filter(|c| (DOCK_MIN..=DOCK_MAX).contains(c)).unwrap_or(DOCK_W);
    let (form, why) = if o.phone {
        (Form::Phone, Why::None)
    } else if !o.dock {
        (Form::Float, Why::None)
    } else if o.drawer_open && o.width < BROWSER_FROM {
        (Form::Float, Why::Browser)
    } else if o.room() - width < AREA_MIN {
        (Form::Float, if o.drawer_open { Why::Browser } else { Why::Narrow })
    } else {
        (Form::Dock, Why::None)
    };
    CruForm { form, why, width }
}

/// The width the splitter gives when it is dragged (or moved by a key) to `w`: 320 to 560, and never so wide that the
/// workbench keeps under 420 beside the rail, the drawer when it is open, and Cru. What it gives is what is stored.
pub fn clamp_width(w: f64, o: &FormIn) -> f64 {
    let most = DOCK_MAX.min(o.room() - AREA_MIN).max(DOCK_MIN);
    w.clamp(DOCK_MIN, most)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::json;

    #[test]
    fn cru_forms_fixture() {
        let f = json("cru-forms.json");
        let cases = f["cases"].as_array().unwrap();
        let mut wrong = Vec::new();
        for c in cases {
            let i = &c["in"];
            let n = |k: &str| i[k].as_f64();
            let got = cru_form(&FormIn {
                width: n("width").unwrap_or(0.0),
                phone: i["phone"].as_bool().unwrap_or(false),
                dock: i["dock"].as_bool().unwrap_or(false),
                drawer_open: i["drawerOpen"].as_bool().unwrap_or(false),
                rail: n("rail").unwrap_or(0.0),
                cru: n("cru"),
                browser: n("browser"),
            });
            let want = (c["out"]["form"].as_str().unwrap(), c["out"]["why"].as_str().unwrap_or(""));
            let got = (got.form.key(), got.why.key());
            if got != want {
                wrong.push(format!("{}: want {want:?}, got {got:?}", c["name"]));
            }
        }
        assert!(cases.len() >= 10, "the fixture has its cases");
        assert!(wrong.is_empty(), "{} of {} differ:\n{}", wrong.len(), cases.len(), wrong.join("\n"));
    }

    /// The reason is the drawer whenever it is open and Cru cannot dock (the Director's ruling, 18 Dec).
    #[test]
    fn with_the_drawer_open_the_reason_is_the_browser() {
        let at = |width: f64, drawer_open: bool| {
            let c = cru_form(&FormIn { width, dock: true, drawer_open, rail: 56.0, ..Default::default() });
            (c.form, c.why)
        };
        assert_eq!(at(1279.0, true), (Form::Float, Why::Browser));
        assert_eq!(at(1300.0, true), (Form::Float, Why::Browser));
        assert_eq!(at(1348.0, true), (Form::Dock, Why::None));
        assert_eq!(at(861.0, false), (Form::Float, Why::Narrow));
        assert_eq!(at(862.0, false), (Form::Dock, Why::None));
    }

    #[test]
    fn the_dock_button_says_why_it_is_unavailable() {
        assert_eq!(Why::None.dock_why(), "");
        assert_eq!(Why::Narrow.dock_why(), "Too narrow to dock");
        assert_eq!(Why::Browser.dock_why(), "Too narrow to dock beside the browser");
    }

    #[test]
    fn the_docked_width_stays_in_its_range_and_leaves_the_workbench_420() {
        let at = |w: f64, width: f64| clamp_width(w, &FormIn { width, rail: 56.0, ..Default::default() });
        assert_eq!(at(100.0, 1440.0), 320.0);
        assert_eq!(at(900.0, 1440.0), 560.0);
        assert_eq!(at(560.0, 1000.0), 1000.0 - 56.0 - 6.0 - 420.0);
        assert_eq!(at(380.0, 1440.0), 380.0);
        // Too small a window for any dock still answers the least width, never under it.
        assert_eq!(at(380.0, 700.0), 320.0);
    }

    /// The page's own cruFormNow, cruWidth and splitter: the form asked with the width as it was stored, one out of its
    /// range read as 380, and the drawer left its room in a drag.
    #[test]
    fn the_form_and_the_width_as_the_page_has_them() {
        let f = json("port-repairs.json");
        let cases = f["cru"].as_array().unwrap();
        assert_eq!(cases.len(), 22);
        let mut wrong = Vec::new();
        for c in cases {
            let (i, out) = (&c["in"], &c["out"]);
            let o = FormIn {
                width: i["width"].as_f64().unwrap(),
                phone: i["phone"].as_bool().unwrap(),
                dock: i["dock"].as_bool().unwrap(),
                drawer_open: !i["drawer"].is_null(),
                rail: i["rail"].as_f64().unwrap(),
                cru: i["stored"].as_f64(),
                browser: i["drawer"].as_f64(),
            };
            let got = cru_form(&o);
            if (got.form.key(), got.why.key(), Some(got.width)) != (out["form"].as_str().unwrap(), out["why"].as_str().unwrap(), out["width"].as_f64()) {
                wrong.push(format!("{i}: {got:?}, not {out}"));
            }
            for d in out["drag"].as_array().unwrap() {
                let w = clamp_width(d[0].as_f64().unwrap(), &o);
                if Some(w) != d[1].as_f64() {
                    wrong.push(format!("{i}: dragged to {}: {w}, not {}", d[0], d[1]));
                }
            }
        }
        assert!(wrong.is_empty(), "{} wrong:\n{}", wrong.len(), wrong.join("\n"));
        assert_eq!(cru_form(&FormIn { width: 1440.0, dock: true, cru: Some(f64::NAN), ..Default::default() }).width, DOCK_W);
    }
}
