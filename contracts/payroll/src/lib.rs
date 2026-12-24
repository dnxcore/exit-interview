//! A payroll table owned through OpenZeppelin's `Ownable`, unchanged: two-step ownership with
//! `transfer_ownership` and `accept_ownership`. One of the five demo contracts.
#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, Address, Env};
use stellar_access::ownable::{self, Ownable};

const LEDGERS_PER_DAY: u32 = 17_280;

#[contracttype]
pub enum Key {
    Salary(Address),
}

#[contract]
pub struct Payroll;

#[contractimpl]
impl Payroll {
    pub fn __constructor(env: Env, owner: Address) {
        ownable::set_owner(&env, &owner);
        keep_alive(&env);
    }

    pub fn set_salary(env: Env, employee: Address, amount: i128) {
        ownable::enforce_owner_auth(&env);
        assert!(amount >= 0, "negative salary");
        let key = Key::Salary(employee);
        env.storage().persistent().set(&key, &amount);
        env.storage()
            .persistent()
            .extend_ttl(&key, 130 * LEDGERS_PER_DAY, 150 * LEDGERS_PER_DAY);
        keep_alive(&env);
    }

    pub fn salary(env: Env, employee: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&Key::Salary(employee))
            .unwrap_or(0)
    }
}

#[contractimpl(contracttrait)]
impl Ownable for Payroll {}

fn keep_alive(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(130 * LEDGERS_PER_DAY, 150 * LEDGERS_PER_DAY);
}
