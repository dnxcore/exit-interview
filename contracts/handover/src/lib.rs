//! Hands the admin rights on a list of contracts from a leaver to a successor in one call.
//!
//! The contract stores nothing and has no admin of its own. In Solidity terms it is a stateless
//! multicall that needs two signatures: the leaver's and the successor's.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, Address, Env, IntoVal,
    Symbol, Val, Vec,
};

const LEDGERS_PER_DAY: u32 = 17_280;
const KEEP_ALIVE_BELOW: u32 = 130 * LEDGERS_PER_DAY;
const KEEP_ALIVE_FOR: u32 = 150 * LEDGERS_PER_DAY;

/// How one contract changes its admin.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Method {
    /// `set(successor)`, signed by the current admin. Stellar asset contracts work this way.
    Set(Symbol),
    /// `offer(successor, live_until_ledger)` signed by the current admin, then `accept()` signed by
    /// the successor. OpenZeppelin's `Ownable` works this way. Both happen in this one call.
    OfferAccept(Symbol, Symbol, u32),
}

/// One line of the list.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Item {
    pub contract: Address,
    /// Read-only function that returns the current admin.
    pub holder: Symbol,
    pub method: Method,
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    NothingToHandOver = 1,
    SameKey = 2,
    /// A contract on the list is not held by the leaver.
    NotHeldByLeaver = 3,
    /// The call went through, but the successor still is not the admin.
    DidNotMove = 4,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HandedOver {
    #[topic]
    pub leaver: Address,
    #[topic]
    pub successor: Address,
    pub contract: Address,
}

#[contract]
pub struct Handover;

#[contractimpl]
impl Handover {
    pub fn __constructor(env: Env) {
        keep_alive(&env);
    }

    /// Moves every contract in `items` from `leaver` to `successor`, or none of them.
    ///
    /// Returning an error, or any failure inside one of the listed contracts, rolls the whole
    /// transaction back, including the contracts that had already moved.
    pub fn hand_over(
        env: Env,
        leaver: Address,
        successor: Address,
        items: Vec<Item>,
    ) -> Result<(), Error> {
        // Checked first: one address cannot authorize the same call twice.
        if leaver == successor {
            return Err(Error::SameKey);
        }
        if items.is_empty() {
            return Err(Error::NothingToHandOver);
        }
        leaver.require_auth();
        successor.require_auth();
        keep_alive(&env);

        for item in items.iter() {
            if holder(&env, &item) != leaver {
                return Err(Error::NotHeldByLeaver);
            }
            match &item.method {
                Method::Set(set) => {
                    let args: Vec<Val> = (successor.clone(),).into_val(&env);
                    env.invoke_contract::<Val>(&item.contract, set, args);
                }
                Method::OfferAccept(offer, accept, live_until) => {
                    let args: Vec<Val> = (successor.clone(), *live_until).into_val(&env);
                    env.invoke_contract::<Val>(&item.contract, offer, args);
                    env.invoke_contract::<Val>(&item.contract, accept, Vec::new(&env));
                }
            }
            if holder(&env, &item) != successor {
                return Err(Error::DidNotMove);
            }
            HandedOver {
                leaver: leaver.clone(),
                successor: successor.clone(),
                contract: item.contract.clone(),
            }
            .publish(&env);
        }
        Ok(())
    }
}

fn holder(env: &Env, item: &Item) -> Address {
    env.invoke_contract(&item.contract, &item.holder, Vec::new(env))
}

fn keep_alive(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(KEEP_ALIVE_BELOW, KEEP_ALIVE_FOR);
}

#[cfg(test)]
mod test;
