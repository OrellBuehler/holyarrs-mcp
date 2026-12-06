use serde_json::Value;

pub fn parse(text: &str) -> Result<Value, String> {
    match serde_json::from_str::<Value>(text) {
        Ok(v) => Ok(v),
        Err(e) => match v8_message(text) {
            Some(m) => Err(m),
            None => match serde_json::from_str::<Value>(&null_overflowing_numbers(text)) {
                Ok(v) => Ok(v),
                Err(_) => Err(e.to_string()),
            },
        },
    }
}

fn null_overflowing_numbers(text: &str) -> String {
    let b = text.as_bytes();
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    let mut copied = 0;
    while i < b.len() {
        match b[i] {
            b'"' => {
                i += 1;
                while i < b.len() && b[i] != b'"' {
                    i += if b[i] == b'\\' { 2 } else { 1 };
                }
                i += 1;
            }
            b'-' | b'0'..=b'9' => {
                let start = i;
                while i < b.len() && matches!(b[i], b'-' | b'+' | b'.' | b'e' | b'E' | b'0'..=b'9')
                {
                    i += 1;
                }
                if text[start..i].parse::<f64>().is_ok_and(f64::is_infinite) {
                    out.push_str(&text[copied..start]);
                    out.push_str("null");
                    copied = i;
                }
            }
            _ => i += 1,
        }
    }
    out.push_str(&text[copied.min(text.len())..]);
    out
}

#[derive(Clone, Copy, PartialEq)]
enum Token {
    Eos,
    Number,
    Str,
    Other,
}

struct Scanner {
    s: Vec<u16>,
    pos: usize,
}

type Fail = String;

const CONTEXT: usize = 10;

impl Scanner {
    fn peek(&self) -> Option<u16> {
        self.s.get(self.pos).copied()
    }

    fn skip_ws(&mut self) {
        while matches!(self.peek(), Some(0x20 | 0x09 | 0x0a | 0x0d)) {
            self.pos += 1;
        }
    }

    fn token_at(&self, pos: usize) -> Token {
        match self.s.get(pos) {
            None => Token::Eos,
            Some(0x22) => Token::Str,
            Some(0x2d | 0x30..=0x39) => Token::Number,
            Some(_) => Token::Other,
        }
    }

    fn line_col(&self) -> (usize, usize) {
        let mut line = 1;
        let mut last_break = 0;
        let mut i = 0;
        while i < self.pos {
            if self.s[i] == 0x0d && i + 1 < self.pos && self.s[i + 1] == 0x0a {
                i += 1;
            }
            if self.s[i] == 0x0d || self.s[i] == 0x0a {
                line += 1;
                last_break = i + 1;
            }
            i += 1;
        }
        (line, 1 + i - last_break)
    }

    fn located(&self, what: &str) -> Fail {
        let (line, col) = self.line_col();
        format!(
            "{what} in JSON at position {} (line {line} column {col})",
            self.pos
        )
    }

    fn unexpected(&self, custom: Option<&str>) -> Fail {
        self.unexpected_at_token(self.token_at(self.pos), custom)
    }

    fn unexpected_at_token(&self, token: Token, custom: Option<&str>) -> Fail {
        if let Some(c) = custom {
            return self.located(c);
        }
        match token {
            Token::Eos => "Unexpected end of JSON input".into(),
            Token::Number => self.located("Unexpected number"),
            Token::Str => self.located("Unexpected string"),
            Token::Other => {
                let whole = String::from_utf16_lossy(&self.s);
                if matches!(whole.as_str(), "NaN" | "Infinity" | "undefined") {
                    return format!("\"{whole}\" is not valid JSON");
                }
                let ch = String::from_utf16_lossy(&self.s[self.pos..self.pos + 1]);
                let len = self.s.len();
                if len < CONTEXT * 2 + 1 {
                    return format!("Unexpected token '{ch}', \"{whole}\" is not valid JSON");
                }
                let slice = |a: usize, b: usize| String::from_utf16_lossy(&self.s[a..b]);
                if self.pos < CONTEXT {
                    format!(
                        "Unexpected token '{ch}', \"{}\"... is not valid JSON",
                        slice(0, self.pos + CONTEXT)
                    )
                } else if self.pos < len - CONTEXT {
                    format!(
                        "Unexpected token '{ch}', ...\"{}\"... is not valid JSON",
                        slice(self.pos - CONTEXT, self.pos + CONTEXT)
                    )
                } else {
                    format!(
                        "Unexpected token '{ch}', ...\"{}\" is not valid JSON",
                        slice(self.pos - CONTEXT, len)
                    )
                }
            }
        }
    }

    fn literal(&mut self, word: &str) -> Result<(), Fail> {
        for b in word.bytes() {
            match self.peek() {
                None => return Err("Unexpected end of JSON input".into()),
                Some(c) if c == b as u16 => self.pos += 1,
                Some(_) => return Err(self.unexpected(None)),
            }
        }
        Ok(())
    }

    fn string(&mut self) -> Result<(), Fail> {
        self.pos += 1;
        loop {
            match self.peek() {
                None => return Err(self.located("Unterminated string")),
                Some(0x22) => {
                    self.pos += 1;
                    return Ok(());
                }
                Some(c) if c < 0x20 => {
                    return Err(self.located("Bad control character in string literal"))
                }
                Some(0x5c) => {
                    self.pos += 1;
                    match self.peek() {
                        None => return Err(self.located("Unterminated string")),
                        Some(0x75) => {
                            self.pos += 1;
                            for _ in 0..4 {
                                match self.peek() {
                                    Some(h) if (h as u8 as char).is_ascii_hexdigit() && h < 128 => {
                                        self.pos += 1
                                    }
                                    _ => return Err(self.located("Bad Unicode escape")),
                                }
                            }
                        }
                        Some(c) if b"\"\\/bfnrt".contains(&(c as u8)) && c < 128 => self.pos += 1,
                        Some(_) => return Err(self.located("Bad escaped character")),
                    }
                }
                Some(_) => self.pos += 1,
            }
        }
    }

    fn digits(&mut self) -> bool {
        let start = self.pos;
        while matches!(self.peek(), Some(0x30..=0x39)) {
            self.pos += 1;
        }
        self.pos > start
    }

    fn number(&mut self) -> Result<(), Fail> {
        if self.peek() == Some(0x2d) {
            self.pos += 1;
            if !matches!(self.peek(), Some(0x30..=0x39)) {
                return Err(self.located("No number after minus sign"));
            }
        }
        if self.peek() == Some(0x30) {
            self.pos += 1;
            if matches!(self.peek(), Some(0x30..=0x39)) {
                return Err(self.located("Unexpected number"));
            }
        } else {
            self.digits();
        }
        if self.peek() == Some(0x2e) {
            self.pos += 1;
            if !self.digits() {
                return Err(self.located("Unterminated fractional number"));
            }
        }
        if matches!(self.peek(), Some(0x65 | 0x45)) {
            self.pos += 1;
            if matches!(self.peek(), Some(0x2b | 0x2d)) {
                self.pos += 1;
            }
            if !self.digits() {
                return Err(self.located("Exponent part is missing a number"));
            }
        }
        Ok(())
    }

    fn value(&mut self) -> Result<(), Fail> {
        self.skip_ws();
        match self.peek() {
            None => Err("Unexpected end of JSON input".into()),
            Some(0x22) => self.string(),
            Some(0x2d | 0x30..=0x39) => self.number(),
            Some(0x74) => self.literal("true"),
            Some(0x66) => self.literal("false"),
            Some(0x6e) => self.literal("null"),
            Some(0x7b) => self.object(),
            Some(0x5b) => self.array(),
            Some(_) => Err(self.unexpected(None)),
        }
    }

    fn property(&mut self) -> Result<(), Fail> {
        self.string()?;
        self.skip_ws();
        if self.peek() != Some(0x3a) {
            return Err(self.unexpected(Some("Expected ':' after property name")));
        }
        self.pos += 1;
        self.value()
    }

    fn object(&mut self) -> Result<(), Fail> {
        self.pos += 1;
        self.skip_ws();
        if self.peek() == Some(0x7d) {
            self.pos += 1;
            return Ok(());
        }
        if self.peek() != Some(0x22) {
            return Err(self.unexpected(Some("Expected property name or '}'")));
        }
        self.property()?;
        loop {
            self.skip_ws();
            match self.peek() {
                Some(0x2c) => {
                    self.pos += 1;
                    self.skip_ws();
                    if self.peek() != Some(0x22) {
                        return Err(self.unexpected(Some("Expected double-quoted property name")));
                    }
                    self.property()?;
                }
                Some(0x7d) => {
                    self.pos += 1;
                    return Ok(());
                }
                _ => return Err(self.unexpected(Some("Expected ',' or '}' after property value"))),
            }
        }
    }

    fn array(&mut self) -> Result<(), Fail> {
        self.pos += 1;
        self.skip_ws();
        if self.peek() == Some(0x5d) {
            self.pos += 1;
            return Ok(());
        }
        self.value()?;
        loop {
            self.skip_ws();
            match self.peek() {
                Some(0x2c) => {
                    self.pos += 1;
                    self.value()?;
                }
                Some(0x5d) => {
                    self.pos += 1;
                    return Ok(());
                }
                _ => return Err(self.unexpected(Some("Expected ',' or ']' after array element"))),
            }
        }
    }
}

fn v8_message(text: &str) -> Option<String> {
    let mut sc = Scanner {
        s: text.encode_utf16().collect(),
        pos: 0,
    };
    if let Err(e) = sc.value() {
        return Some(e);
    }
    sc.skip_ws();
    if sc.peek().is_some() {
        let (line, col) = sc.line_col();
        return Some(format!(
            "Unexpected non-whitespace character after JSON at position {} (line {line} column {col})",
            sc.pos
        ));
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn message(text: &str) -> String {
        parse(text).unwrap_err()
    }

    #[test]
    fn reproduces_v8_messages() {
        let cases = [
            ("", "Unexpected end of JSON input"),
            ("{", "Expected property name or '}' in JSON at position 1 (line 1 column 2)"),
            ("[1,", "Unexpected end of JSON input"),
            ("{\"a\"", "Expected ':' after property name in JSON at position 4 (line 1 column 5)"),
            ("{\"a\":1,", "Expected double-quoted property name in JSON at position 7 (line 1 column 8)"),
            ("nope", "Unexpected token 'o', \"nope\" is not valid JSON"),
            ("[1 2]", "Expected ',' or ']' after array element in JSON at position 3 (line 1 column 4)"),
            ("{\"a\":1}x", "Unexpected non-whitespace character after JSON at position 7 (line 1 column 8)"),
            ("\"abc", "Unterminated string in JSON at position 4 (line 1 column 5)"),
            ("[1,]", "Unexpected token ']', \"[1,]\" is not valid JSON"),
            ("tru", "Unexpected end of JSON input"),
            ("01", "Unexpected number in JSON at position 1 (line 1 column 2)"),
            ("-", "No number after minus sign in JSON at position 1 (line 1 column 2)"),
            ("1.", "Unterminated fractional number in JSON at position 2 (line 1 column 3)"),
            ("1e", "Exponent part is missing a number in JSON at position 2 (line 1 column 3)"),
            ("[\"a\nb\"]", "Bad control character in string literal in JSON at position 3 (line 1 column 4)"),
            ("{\"a\":\"\\x\"}", "Bad escaped character in JSON at position 7 (line 1 column 8)"),
            ("\"\\u12\"", "Bad Unicode escape in JSON at position 5 (line 1 column 6)"),
            ("NaN", "\"NaN\" is not valid JSON"),
            (
                "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
                "Unexpected token 'x', \"xxxxxxxxxx\"... is not valid JSON",
            ),
            (
                "{\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\": nope, \"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\":1}",
                "Unexpected token 'o', ...\"aaaaaa\": nope, \"bbbb\"... is not valid JSON",
            ),
        ];
        for (input, expected) in cases {
            assert_eq!(message(input), expected, "{input:?}");
        }
    }

    #[test]
    fn parses_valid_documents() {
        assert_eq!(parse("{\"a\": [1, 2.5, null]}").unwrap()["a"][1], 2.5);
    }

    #[test]
    fn nulls_numbers_that_overflow_to_infinity() {
        let v = parse("{\"a\":1e400,\"b\":\"1e400\",\"c\":[-1e999,3]}").unwrap();
        assert_eq!(v["a"], Value::Null);
        assert_eq!(v["b"], "1e400");
        assert_eq!(v["c"][0], Value::Null);
        assert_eq!(v["c"][1], 3);
    }
}
