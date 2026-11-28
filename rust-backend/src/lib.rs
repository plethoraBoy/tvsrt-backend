#![allow(dead_code)]

pub mod common;
pub mod config;
pub mod database;
pub mod errors;
pub mod middleware;
pub mod modules;

#[cfg(test)]
mod tests {
    #[test]
    fn it_works() {
        assert_eq!(2 + 2, 4);
    }
}