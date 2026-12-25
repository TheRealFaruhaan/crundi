//! An answer or an event of the server read as JSON, half an emoji in it too.
//!
//! A text cut in the middle of an emoji is sent as `\ud83d` without its other half. JavaScript reads that; serde_json
//! refuses the whole answer for it, and the screen is empty until another one comes. Older servers will go on sending
//! them, so every answer and every event is read here: a half alone becomes U+FFFD, the mark for a character that is
//! not known. Held by the `json` of scripts/fixtures/port-repairs.json, what node's JSON.parse and toWellFormed give.

use serde_json::Value;

/// `text` as JSON. One that serde_json takes is read once, from the bytes given; only when it is refused is it looked
/// through for halves, and read again when it had any. The error is of the text as it came: nothing in it moves.
pub fn parse(text: &[u8]) -> serde_json::Result<Value> {
    serde_json::from_slice(text).or_else(|e| match whole(text) {
        Some(mended) => serde_json::from_slice(&mended),
        None => Err(e),
    })
}

/// The number a `\uXXXX` at `i` writes.
fn unit(b: &[u8], i: usize) -> Option<u16> {
    let [b'\\', b'u', hex @ ..] = b.get(i..i + 6)? else { return None };
    // from_str_radix takes a sign, JSON does not.
    let hex = std::str::from_utf8(hex).ok().filter(|h| h.bytes().all(|c| c.is_ascii_hexdigit()))?;
    u16::from_str_radix(hex, 16).ok()
}

/// The text with each half of a pair that is alone written `\ufffd`, as long as it was; None when it has none.
fn whole(text: &[u8]) -> Option<Vec<u8>> {
    let mut out: Option<Vec<u8>> = None;
    let mut i = 0;
    // A backslash is only ever inside a string, and takes the character after it along: `\\ud83d` is a backslash and text.
    while let Some(at) = text.get(i..).and_then(|r| r.iter().position(|c| *c == b'\\')) {
        i += at;
        i += match unit(text, i) {
            None => 2,
            Some(0xD800..=0xDBFF) if matches!(unit(text, i + 6), Some(0xDC00..=0xDFFF)) => 12,
            Some(0xD800..=0xDFFF) => {
                out.get_or_insert_with(|| text.to_vec())[i..i + 6].copy_from_slice(b"\\ufffd");
                6
            }
            Some(_) => 6,
        };
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::json;

    #[test]
    fn half_an_emoji_is_read_as_the_web_reads_it() {
        let f = json("port-repairs.json");
        let cases = f["json"].as_array().unwrap();
        assert_eq!(cases.len(), 18);
        for c in cases {
            let text = c["text"].as_str().unwrap();
            assert_eq!(parse(text.as_bytes()).ok().as_ref(), Some(&c["expect"]), "{text}");
        }
    }

    /// A text without a half is never copied, and one with a half has nothing else changed.
    #[test]
    fn only_the_halves_change() {
        for good in [r#"{"a":"\ud83d\ude00 \\ud83d \u0041 \n","b":[1,2.5]}"#, r#""\\\\\\ude00""#, "[]", ""] {
            assert_eq!(whole(good.as_bytes()), None, "{good}");
        }
        let cut = r#"{"k\t":"\\\ud83d\ud83d\ude00","n":1.4000000000000001}"#;
        assert_eq!(whole(cut.as_bytes()).unwrap(), cut.replacen(r"\ud83d", r"\ufffd", 1).as_bytes());
    }

    /// What is not JSON stays an error, at the place it is wrong in the text as it came.
    #[test]
    fn what_is_not_json_is_refused() {
        for bad in [r#"{"a":"\ud83d""#, r#"["\ud83"]"#, r#"["\ud83d\"#, r#"["\ud8+1"]"#, "{\"a\":\"\\", "\"\\ud83d\" x", "nonsense", ""] {
            assert!(parse(bad.as_bytes()).is_err(), "{bad}");
        }
        assert!(parse(b"[\"\\ud83d \xff\"]").is_err());
        assert_eq!(parse(br#"["\ud83d", x]"#).unwrap_err().column(), 12);
    }
}
