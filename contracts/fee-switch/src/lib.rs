//! The product's fee setting: only its admin can change it. One of the five demo contracts.
#![no_std]

use soroban_sdk::{contract, contractevent, contractimpl, contracttype, Address, Env};

const LEDGERS_PER_DAY: u32 = 17_280;
const MAX_FEE_BPS: u32 = 10_000;

#[contracttype]
pub enum Key {
    Admin,
    FeeBps,
}

#[contractevent]
pub struct AdminChanged {
    pub admin: Address,
}

#[contract]
pub struct FeeSwitch;

#[contractimpl]
impl FeeSwitch {
    pub fn __constructor(env: Env, admin: Address, fee_bps: u32) {
        assert!(fee_bps <= MAX_FEE_BPS, "fee above 100%");
        env.storage().instance().set(&Key::Admin, &admin);
        env.storage().instance().set(&Key::FeeBps, &fee_bps);
        keep_alive(&env);
    }

    pub fn admin(env: Env) -> Address {
        env.storage().instance().get(&Key::Admin).unwrap()
    }

    pub fn set_admin(env: Env, new_admin: Address) {
        Self::admin(env.clone()).require_auth();
        env.storage().instance().set(&Key::Admin, &new_admin);
        keep_alive(&env);
        AdminChanged { admin: new_admin }.publish(&env);
    }

    pub fn fee_bps(env: Env) -> u32 {
        env.storage().instance().get(&Key::FeeBps).unwrap()
    }

    pub fn set_fee(env: Env, fee_bps: u32) {
        Self::admin(env.clone()).require_auth();
        assert!(fee_bps <= MAX_FEE_BPS, "fee above 100%");
        env.storage().instance().set(&Key::FeeBps, &fee_bps);
        keep_alive(&env);
    }
}

fn keep_alive(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(130 * LEDGERS_PER_DAY, 150 * LEDGERS_PER_DAY);
}
