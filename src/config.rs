use crate::holyarrs::client::normalize_base_url;
use crate::js::trim;

pub const MISSING: &str = "HOLYARRS_URL (or HOLYARRS_SERVER) and HOLYARRS_API_KEY environment variables are required. Make an API key in HolyArrs under Settings > API > API keys.";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Config {
    pub base_url: String,
    pub api_key: String,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        Self::from_lookup(|k| std::env::var(k).ok())
    }

    pub fn from_lookup(lookup: impl Fn(&str) -> Option<String>) -> Result<Self, String> {
        let non_empty = |k: &str| lookup(k).filter(|v| !v.is_empty());
        let raw_url = trim(
            &non_empty("HOLYARRS_URL")
                .or_else(|| non_empty("HOLYARRS_SERVER"))
                .unwrap_or_default(),
        )
        .to_string();
        let api_key = trim(&lookup("HOLYARRS_API_KEY").unwrap_or_default()).to_string();
        if raw_url.is_empty() || api_key.is_empty() {
            return Err(MISSING.to_string());
        }
        Ok(Self {
            base_url: normalize_base_url(&raw_url),
            api_key,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lookup(vars: &'static [(&'static str, &'static str)]) -> impl Fn(&str) -> Option<String> {
        move |k| {
            vars.iter()
                .find(|(name, _)| *name == k)
                .map(|(_, v)| v.to_string())
        }
    }

    #[test]
    fn fails_when_the_url_or_the_api_key_is_missing() {
        assert_eq!(
            Config::from_lookup(lookup(&[("HOLYARRS_URL", ""), ("HOLYARRS_SERVER", "")])),
            Err(MISSING.to_string())
        );
        assert!(Config::from_lookup(lookup(&[("HOLYARRS_URL", "http://holyarrs")])).is_err());
        assert!(Config::from_lookup(lookup(&[("HOLYARRS_API_KEY", "hak_abc")])).is_err());
    }

    #[test]
    fn accepts_holyarrs_server_and_adds_a_missing_scheme() {
        let config = Config::from_lookup(lookup(&[
            ("HOLYARRS_URL", ""),
            ("HOLYARRS_SERVER", "holyarrs.local:6262/"),
            ("HOLYARRS_API_KEY", "hak_abc"),
        ]))
        .unwrap();
        assert_eq!(config.base_url, "http://holyarrs.local:6262");
        assert_eq!(config.api_key, "hak_abc");
    }

    #[test]
    fn keeps_an_explicit_https_scheme_and_strips_trailing_slashes() {
        let config = Config::from_lookup(lookup(&[
            ("HOLYARRS_URL", "https://holyarrs.example.com///"),
            ("HOLYARRS_API_KEY", "hak_abc"),
        ]))
        .unwrap();
        assert_eq!(config.base_url, "https://holyarrs.example.com");
    }

    #[test]
    fn keeps_a_url_base_and_strips_a_trailing_api_v1() {
        let config = Config::from_lookup(lookup(&[
            ("HOLYARRS_URL", "https://media.example.com/holyarrs/api/v1/"),
            ("HOLYARRS_API_KEY", "hak_abc"),
        ]))
        .unwrap();
        assert_eq!(config.base_url, "https://media.example.com/holyarrs");
        for (given, expected) in [
            ("http://h/API", "http://h"),
            ("http://h/x/api/", "http://h/x"),
            ("http://h/api/v1/api", "http://h/api/v1"),
            ("http://h//api/v1", "http://h/"),
        ] {
            let config = Config::from_lookup(|k| match k {
                "HOLYARRS_URL" => Some(given.to_string()),
                "HOLYARRS_API_KEY" => Some("hak_abc".to_string()),
                _ => None,
            })
            .unwrap();
            assert_eq!(config.base_url, expected, "{given}");
        }
    }

    #[test]
    fn a_blank_holyarrs_url_does_not_fall_back_to_holyarrs_server() {
        assert!(Config::from_lookup(lookup(&[
            ("HOLYARRS_URL", "  "),
            ("HOLYARRS_SERVER", "http://holyarrs"),
            ("HOLYARRS_API_KEY", "hak_abc"),
        ]))
        .is_err());
    }

    #[test]
    fn trims_whitespace_around_both_values() {
        let config = Config::from_lookup(lookup(&[
            ("HOLYARRS_URL", "  http://holyarrs:6262 \n"),
            ("HOLYARRS_API_KEY", " key "),
        ]))
        .unwrap();
        assert_eq!(config.base_url, "http://holyarrs:6262");
        assert_eq!(config.api_key, "key");
    }
}
