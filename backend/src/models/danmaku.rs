use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DanmakuItem {
    pub id: String,
    pub time: f64,
    /// 1/2/3/6 = scroll, 4 = bottom, 5 = top.
    pub mode: u8,
    pub font_size: u8,
    pub color: String,
    pub text: String,
    pub ctime: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DanmakuResponse {
    pub bvid: String,
    pub cid: u64,
    pub total_count: usize,
    pub items: Vec<DanmakuItem>,
    pub source_endpoint: String,
    pub cached: bool,
}

/// Decodes standard XML named and numeric entities found in Bilibili danmaku payloads.
fn decode_xml_entities(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        let after = &rest[amp + 1..];
        if let Some(semi) = after.find(';') {
            let entity = &after[..semi];
            let decoded = match entity {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                _ if entity.starts_with("#x") || entity.starts_with("#X") => {
                    u32::from_str_radix(&entity[2..], 16)
                        .ok()
                        .and_then(char::from_u32)
                }
                _ if entity.starts_with('#') => entity[1..].parse::<u32>().ok().and_then(char::from_u32),
                _ => None,
            };
            if let Some(ch) = decoded {
                out.push(ch);
                rest = &after[semi + 1..];
                continue;
            }
        }
        out.push('&');
        rest = after;
    }
    out.push_str(rest);
    out
}

/// Parses flat Bilibili XML danmaku entries (`<d p="time,mode,size,color,ctime,pool,hash,dmid,weight">text</d>`).
pub fn parse_danmaku_xml(xml: &str) -> Vec<DanmakuItem> {
    let mut items = Vec::new();
    let mut rest = xml;
    let mut fallback_idx: u64 = 0;

    while let Some(start_idx) = rest.find("<d ") {
        let after_start = &rest[start_idx + 3..];
        let Some(tag_end) = after_start.find('>') else {
            break;
        };
        let attrs = &after_start[..tag_end];
        let body_start = &after_start[tag_end + 1..];
        let Some(close_idx) = body_start.find("</d>") else {
            break;
        };
        let raw_text = &body_start[..close_idx];
        rest = &body_start[close_idx + 4..];

        let p_value = extract_attr(attrs, "p");
        let Some(p) = p_value else {
            continue;
        };
        let fields: Vec<&str> = p.split(',').collect();
        if fields.len() < 5 {
            continue;
        }

        let Ok(time) = fields[0].trim().parse::<f64>() else {
            continue;
        };
        if !time.is_finite() || time < 0.0 {
            continue;
        }
        let mode = fields[1].trim().parse::<u8>().unwrap_or(1);
        // Only keep standard renderable modes (scroll/bottom/top/reverse).
        if !(1..=6).contains(&mode) {
            continue;
        }
        let font_size = fields[2].trim().parse::<u8>().unwrap_or(25);
        let color_int = fields[3].trim().parse::<u32>().unwrap_or(0xFFFFFF);
        let ctime = fields[4].trim().parse::<i64>().unwrap_or(0);
        let text = decode_xml_entities(raw_text).trim().to_string();
        if text.is_empty() {
            continue;
        }

        let id = fields
            .get(7)
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned)
            .unwrap_or_else(|| {
                fallback_idx += 1;
                format!("dm-{fallback_idx}")
            });

        items.push(DanmakuItem {
            id,
            time,
            mode,
            font_size,
            color: format!("#{:06x}", color_int & 0xFFFFFF),
            text,
            ctime,
        });
    }

    items.sort_by(|a, b| a.time.total_cmp(&b.time));
    items
}

fn extract_attr<'a>(attrs: &'a str, name: &str) -> Option<&'a str> {
    let double_pat = format!("{name}=\"");
    if let Some(pos) = attrs.find(&double_pat) {
        let start = pos + double_pat.len();
        let end = attrs[start..].find('"')?;
        return Some(&attrs[start..start + end]);
    }
    let single_pat = format!("{name}='");
    if let Some(pos) = attrs.find(&single_pat) {
        let start = pos + single_pat.len();
        let end = attrs[start..].find('\'')?;
        return Some(&attrs[start..start + end]);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_sorts_and_decodes_danmaku_xml() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?><i>
            <d p="12.5,5,25,16707842,1797858904,0,abc,999,10">top &amp; yellow &lt;3</d>
            <d p="3.2,1,25,16777215,1797858900,0,def,888,10">first scroll &#65;</d>
            <d p="5.0,7,25,16777215,1797858900,0,ghi,777,10">skip advanced mode 7</d>
            <d p="bad">skip malformed</d>
        </i>"#;

        let items = parse_danmaku_xml(xml);
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].id, "888");
        assert_eq!(items[0].text, "first scroll A");
        assert_eq!(items[0].color, "#ffffff");
        assert_eq!(items[0].mode, 1);

        assert_eq!(items[1].id, "999");
        assert_eq!(items[1].text, "top & yellow <3");
        assert_eq!(items[1].color, "#fef102");
        assert_eq!(items[1].mode, 5);
    }
}
