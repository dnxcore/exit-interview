//! A company treasury: it holds a token and only its admin can pay out. One of the five demo
//! contracts. In Solidity terms: a vault with an `onlyOwner` withdraw.
#![no_std]

use soroban_sdk::{
    contract, contractevent, contractimpl, contracttype, token::TokenClient, Address, Env,
};

const LEDGERS_PER_DAY: u32 = 17_280;

#[contracttype]
pub enum Key {
    Admin,
    Token,
}

#[contractevent]
pub struct AdminChanged {
    pub admin: Address,
}

#[contract]
pub struct Treasury;

#[contractimpl]
impl Treasury {
    pub fn __constructor(env: Env, admin: Address, token: Address) {
        env.storage().instance().set(&Key::Admin, &admin);
        env.storage().instance().set(&Key::Token, &token);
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

    pub fn withdraw(env: Env, to: Address, amount: i128) {
        Self::admin(env.clone()).require_auth();
        let token: Address = env.storage().instance().get(&Key::Token).unwrap();
        TokenClient::new(&env, &token).transfer(&env.current_contract_address(), &to, &amount);
        keep_alive(&env);
    }
}

fn keep_alive(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(130 * LEDGERS_PER_DAY, 150 * LEDGERS_PER_DAY);
}
