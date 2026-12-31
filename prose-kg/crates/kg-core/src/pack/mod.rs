use crate::model::Pack;

/// Built-in standard pack embedded in `kg-core`.
pub const STANDARD_PACK_TOML: &str = include_str!("../../../../packs/standard.toml");

pub fn parse_standard_pack() -> Result<Pack, toml::de::Error> {
    parse_pack_toml(STANDARD_PACK_TOML)
}

pub fn parse_pack_toml(input: &str) -> Result<Pack, toml::de::Error> {
    toml::from_str(input)
}

pub fn serialize_pack_toml(pack: &Pack) -> Result<alloc::string::String, toml::ser::Error> {
    toml::to_string_pretty(pack)
}

#[cfg(test)]
mod tests {
    use alloc::string::ToString;
    use alloc::vec;

    use super::*;
    use crate::model::Node;

    #[test]
    fn round_trips_pack_aliases_through_toml() {
        let pack = Pack {
            id: "personal".to_string(),
            scope: None,
            nodes: vec![Node::new(
                "love:kovan".to_string(),
                "Kovan".to_string(),
                vec!["Kovan MRT".to_string(), "Heartland".to_string()],
                "First dinner spot".to_string(),
            )],
            edges: Vec::new(),
        };

        let raw = serialize_pack_toml(&pack).expect("pack should serialize to TOML");
        let parsed = parse_pack_toml(&raw).expect("serialized TOML should parse back");
        assert_eq!(parsed, pack);
    }

    #[test]
    fn embedded_standard_pack_parses_with_unique_node_ids_and_categories() {
        let pack = parse_standard_pack().expect("embedded standard.toml must parse cleanly");
        assert_eq!(pack.id, "standard");

        let mut seen = alloc::collections::BTreeSet::new();
        for node in &pack.nodes {
            assert!(
                seen.insert(node.id.as_str()),
                "duplicate node id in standard.toml: {}",
                node.id
            );
        }

        assert!(pack.nodes.iter().any(|n| n.id == "std:place:cafe"));
        assert!(pack.nodes.iter().any(|n| n.id == "std:place:sg_kovan"));
        assert!(pack.nodes.iter().any(|n| n.id == "std:food:kopi"));
        assert!(pack.nodes.iter().any(|n| n.id == "std:activity:dining"));
        assert!(pack.nodes.len() >= 90);
    }
}
