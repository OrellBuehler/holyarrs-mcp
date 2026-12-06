use crate::schema::*;

pub fn id() -> S {
    int().gt(0.0)
}

pub fn id_arg(description: &str) -> S {
    id().describe(description)
}
