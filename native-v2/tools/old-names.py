#!/usr/bin/env python3
"""The theme's old names to the design system's (round 12 of phase 8, 25 Dec).

    python3 tools/old-names.py crates

Every `T::old` (and `crundi_theme::T::old`; in crates/theme, `Self::old`) in
the .rs files under the path becomes the new name of the same value. The
old aliases are gone from crates/theme, so a branch written before them that
still says `T::text_muted()` or `T::SP_8` stops compiling at its join: run
this on it, then build. Same values, so the same pixels."""
import re, sys, pathlib
FNS = {  # colour functions: name() -> new()
 'bg':'bg0','bg_secondary':'bg1','bg_tertiary':'bg2','bg_hover':'bg3','bg_card':'bg2','border':'line_2','border_subtle':'line',
 'text':'t1','text_secondary':'t2','text_muted':'t3','accent_hover':'t1','accent_dim':'bg3','accent_dim_on_bg':'bg3','accent_edge':'line_2',
 'amber':'brand_warm','green':'ok','red':'bad','red_dim':'bad_dim','yellow':'warn','sky':'cru_listen','frame_bg':'bg0',
}
CONSTS = {
 'SP_2':'S_05','SP_4':'S_1','SP_6':'S_15','SP_8':'S_2','SP_10':'S_25','SP_12':'S_3','SP_16':'S_4','SP_20':'S_5','SP_24':'S_6','SP_32':'S_8','SP_40':'S_10','SP_48':'S_12',
 'R_CHIP':'R_KEY','R_CONTROL':'R_CTL','R_FIELD':'R_CTL','R_BUBBLE':'R_CARD','R_PILL':'R_FULL',
 'TEXT_10':'TX_COUNT','TEXT_11':'TX_SMALL','TEXT_12':'TX_META','TEXT_13':'TX','TEXT_14':'TX_TITLE','TEXT_15':'TX_BAR','TEXT_16':'TX_KID',
 'W_REGULAR':'W_400','W_MEDIUM':'W_500','W_SEMIBOLD':'W_600','W_BOLD':'W_700','LH_CHAT':'LH_DESC',
 'CONTROL_SM':'H_SM','CONTROL':'H_CTL','DIALOG_W':'ASK_W','DIALOG_W_LG':'ASK_W','DIALOG_W_XL':'FORM_W',
 'ICON_SM':'IC_CHEV','ICON_MD':'IC','ICON_LG':'IC_LG','ICON_XL':'IC_EMPTY','DOT':'DOT_DS','MENU_MIN_W':'MENU_W',
 'BTN_H':'H_CTL','BTN_PAD_X':'S_3','BTN_GAP':'S_2','BTN_ICON':'IC','BTN_H_SM':'H_SM','BTN_PAD_X_SM':'S_25','BTN_TEXT_SM':'TX_META','BTN_TEXT':'TX',
 'BTN_WEIGHT':'W_500','BTN_RADIUS':'R_CTL','BTN_H_LG':'H_FIELD','BTN_PAD_X_LG':'S_4','BTN_WEIGHT_LG':'W_500',
 'ICON_BTN':'H_SM','ICON_BTN_ICON':'IC','ICON_BTN_ROW':'H_PILL','INPUT_H':'H_CTL','INPUT_H_LG':'H_FIELD','INPUT_H_SM':'H_SM','INPUT_PAD_X':'S_3','INPUT_TEXT':'TX',
 'TOGGLE_W':'SWITCH_W','TOGGLE_H':'SWITCH_H','TOGGLE_THUMB':'SWITCH_KNOB','CHECK_BOX':'CHECKBOX','CHECK_GAP':'S_2','CHECK_TEXT':'TX','SPINNER':'SPIN',
 'TOAST_TEXT':'TX','UI_FONT':'SANS','MONO':'MONO_DS','DAY_H':'S_8',
}
root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'crates')
pat_f = re.compile(r'\b(T|Self|crundi_theme::T)::(' + '|'.join(sorted(FNS, key=len, reverse=True)) + r')\(\)')
pat_c = re.compile(r'\b(T|Self|crundi_theme::T)::(' + '|'.join(sorted(CONSTS, key=len, reverse=True)) + r')\b(?!\s*\()')
n = 0
for p in root.rglob('*.rs'):
    if 'vendor' in p.parts: continue
    s = p.read_text()
    theme = p.as_posix().endswith('crates/theme/src/lib.rs')
    def f(m):
        if m.group(1) == 'Self' and not theme: return m.group(0)
        return f"{m.group(1)}::{FNS[m.group(2)]}()"
    def c(m):
        if m.group(1) == 'Self' and not theme: return m.group(0)
        return f"{m.group(1)}::{CONSTS[m.group(2)]}"
    t = pat_c.sub(c, pat_f.sub(f, s))
    if t != s:
        n += sum(1 for _ in pat_f.finditer(s)) + sum(1 for _ in pat_c.finditer(s))
        p.write_text(t)
print('replaced', n)
