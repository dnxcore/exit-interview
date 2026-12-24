extern crate std;

use super::*;
use fee_switch::{FeeSwitch, FeeSwitchClient};
use payroll::{Payroll, PayrollClient};
use soroban_sdk::{
    contract, contractimpl, symbol_short,
    testutils::{Address as _, AuthorizedFunction, AuthorizedInvocation, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    vec,
};
use treasury::{Treasury, TreasuryClient};

/// Where the contracts under test come from: compiled into the test, or the deployed wasm.
#[derive(Clone, Copy)]
enum Build {
    Native,
    #[cfg(feature = "wasm-tests")]
    Wasm,
}

struct Team {
    env: Env,
    leaver: Address,
    successor: Address,
    handover: Address,
    dollar: Address,
    token: Address,
    treasury: Address,
    payroll: Address,
    fees: Address,
}

impl Team {
    fn new(build: Build) -> Team {
        let env = Env::default();
        env.mock_all_auths();
        let leaver = Address::generate(&env);
        let successor = Address::generate(&env);

        let asset = |env: &Env| {
            let issuer = Address::generate(env);
            let sac = env.register_stellar_asset_contract_v2(issuer).address();
            StellarAssetClient::new(env, &sac).set_admin(&leaver);
            sac
        };
        let dollar = asset(&env);
        let token = asset(&env);

        let (handover, treasury, payroll, fees) = match build {
            Build::Native => (
                env.register(Handover, ()),
                env.register(Treasury, (leaver.clone(), dollar.clone())),
                env.register(Payroll, (leaver.clone(),)),
                env.register(FeeSwitch, (leaver.clone(), 30u32)),
            ),
            #[cfg(feature = "wasm-tests")]
            Build::Wasm => {
                mod wasm {
                    pub const HANDOVER: &[u8] =
                        include_bytes!("../../../target/wasm32v1-none/release/handover.wasm");
                    pub const TREASURY: &[u8] =
                        include_bytes!("../../../target/wasm32v1-none/release/treasury.wasm");
                    pub const PAYROLL: &[u8] =
                        include_bytes!("../../../target/wasm32v1-none/release/payroll.wasm");
                    pub const FEES: &[u8] =
                        include_bytes!("../../../target/wasm32v1-none/release/fee_switch.wasm");
                }
                (
                    env.register(wasm::HANDOVER, ()),
                    env.register(wasm::TREASURY, (leaver.clone(), dollar.clone())),
                    env.register(wasm::PAYROLL, (leaver.clone(),)),
                    env.register(wasm::FEES, (leaver.clone(), 30u32)),
                )
            }
        };
        StellarAssetClient::new(&env, &dollar).mint(&treasury, &1_000);

        Team {
            env,
            leaver,
            successor,
            handover,
            dollar,
            token,
            treasury,
            payroll,
            fees,
        }
    }

    fn client(&self) -> HandoverClient<'_> {
        HandoverClient::new(&self.env, &self.handover)
    }

    fn set_item(&self, contract: &Address) -> Item {
        Item {
            contract: contract.clone(),
            holder: symbol_short!("admin"),
            method: Method::Set(symbol_short!("set_admin")),
        }
    }

    fn ownable_item(&self) -> Item {
        Item {
            contract: self.payroll.clone(),
            holder: Symbol::new(&self.env, "get_owner"),
            method: Method::OfferAccept(
                Symbol::new(&self.env, "transfer_ownership"),
                Symbol::new(&self.env, "accept_ownership"),
                1_000,
            ),
        }
    }

    /// The five demo contracts, in the order the page lists them.
    fn items(&self) -> Vec<Item> {
        vec![
            &self.env,
            self.set_item(&self.dollar),
            self.set_item(&self.token),
            self.set_item(&self.treasury),
            self.ownable_item(),
            self.set_item(&self.fees),
        ]
    }

    fn holders(&self) -> [Address; 5] {
        [
            StellarAssetClient::new(&self.env, &self.dollar).admin(),
            StellarAssetClient::new(&self.env, &self.token).admin(),
            TreasuryClient::new(&self.env, &self.treasury).admin(),
            PayrollClient::new(&self.env, &self.payroll)
                .get_owner()
                .unwrap(),
            FeeSwitchClient::new(&self.env, &self.fees).admin(),
        ]
    }

    fn all(&self, who: &Address) -> [Address; 5] {
        core::array::from_fn(|_| who.clone())
    }
}

fn moves_all_five(build: Build) {
    let t = Team::new(build);
    assert_eq!(t.holders(), t.all(&t.leaver));

    t.client().hand_over(&t.leaver, &t.successor, &t.items());

    assert_eq!(t.holders(), t.all(&t.successor));
}

fn moves_none_when_one_is_held_elsewhere(build: Build) {
    let t = Team::new(build);
    let stranger = Address::generate(&t.env);
    // The last contract on the list, so the four before it have already moved when it fails.
    FeeSwitchClient::new(&t.env, &t.fees).set_admin(&stranger);

    let result = t
        .client()
        .try_hand_over(&t.leaver, &t.successor, &t.items());

    assert_eq!(result, Err(Ok(Error::NotHeldByLeaver)));
    let mut expected = t.all(&t.leaver);
    expected[4] = stranger;
    assert_eq!(t.holders(), expected);
    assert_eq!(
        PayrollClient::new(&t.env, &t.payroll).get_owner(),
        Some(t.leaver.clone())
    );
}

#[test]
fn hands_over_all_five_contracts() {
    moves_all_five(Build::Native);
}

#[test]
fn hands_over_nothing_when_one_contract_is_held_elsewhere() {
    moves_none_when_one_is_held_elsewhere(Build::Native);
}

#[cfg(feature = "wasm-tests")]
#[test]
fn built_wasm_hands_over_all_five_contracts() {
    moves_all_five(Build::Wasm);
}

#[cfg(feature = "wasm-tests")]
#[test]
fn built_wasm_hands_over_nothing_when_one_contract_is_held_elsewhere() {
    moves_none_when_one_is_held_elsewhere(Build::Wasm);
}

#[test]
fn asks_each_party_for_exactly_the_calls_on_the_list() {
    let t = Team::new(Build::Native);
    let items = vec![&t.env, t.set_item(&t.fees), t.ownable_item()];

    t.client().hand_over(&t.leaver, &t.successor, &items);

    let auths = t.env.auths();
    let call = |contract: &Address, name: &str, args: Vec<Val>| AuthorizedInvocation {
        function: AuthorizedFunction::Contract((contract.clone(), Symbol::new(&t.env, name), args)),
        sub_invocations: std::vec![],
    };
    let root_args: Vec<Val> = (t.leaver.clone(), t.successor.clone(), items).into_val(&t.env);
    let of = |who: &Address| {
        auths
            .iter()
            .find(|(address, _)| address == who)
            .map(|(_, tree)| tree.clone())
            .unwrap()
    };
    let root = |subs| AuthorizedInvocation {
        function: AuthorizedFunction::Contract((
            t.handover.clone(),
            Symbol::new(&t.env, "hand_over"),
            root_args.clone(),
        )),
        sub_invocations: subs,
    };

    assert_eq!(
        of(&t.leaver),
        root(std::vec![
            call(
                &t.fees,
                "set_admin",
                (t.successor.clone(),).into_val(&t.env)
            ),
            call(
                &t.payroll,
                "transfer_ownership",
                (t.successor.clone(), 1_000u32).into_val(&t.env)
            ),
        ])
    );
    assert_eq!(
        of(&t.successor),
        root(std::vec![call(
            &t.payroll,
            "accept_ownership",
            Vec::new(&t.env)
        )])
    );
}

/// Only `signer` authorizes the handover of the fee switch.
fn only_one_signs(t: &Team, signer: &Address) -> bool {
    let items = vec![&t.env, t.set_item(&t.fees)];
    let sub = MockAuthInvoke {
        contract: &t.fees,
        fn_name: "set_admin",
        args: (t.successor.clone(),).into_val(&t.env),
        sub_invokes: &[],
    };
    let subs = [sub];
    let root = MockAuthInvoke {
        contract: &t.handover,
        fn_name: "hand_over",
        args: (t.leaver.clone(), t.successor.clone(), items.clone()).into_val(&t.env),
        sub_invokes: &subs,
    };
    t.env.mock_auths(&[MockAuth {
        address: signer,
        invoke: &root,
    }]);
    t.client()
        .try_hand_over(&t.leaver, &t.successor, &items)
        .is_ok()
}

#[test]
fn needs_the_successor_to_sign() {
    let t = Team::new(Build::Native);
    assert!(!only_one_signs(&t, &t.leaver));
    assert_eq!(
        FeeSwitchClient::new(&t.env, &t.fees).admin(),
        t.leaver.clone()
    );
}

#[test]
fn needs_the_leaver_to_sign() {
    let t = Team::new(Build::Native);
    assert!(!only_one_signs(&t, &t.successor));
    assert_eq!(
        FeeSwitchClient::new(&t.env, &t.fees).admin(),
        t.leaver.clone()
    );
}

#[test]
fn old_key_is_refused_by_every_contract_afterwards() {
    let t = Team::new(Build::Native);
    t.client().hand_over(&t.leaver, &t.successor, &t.items());

    // Only the old key signs, for exactly the call it makes.
    let old_key_signs = |contract: &Address, name: &'static str, args: Vec<Val>| {
        t.env.mock_auths(&[MockAuth {
            address: &t.leaver,
            invoke: &MockAuthInvoke {
                contract,
                fn_name: name,
                args,
                sub_invokes: &[],
            },
        }]);
    };
    let env = &t.env;
    for asset in [&t.dollar, &t.token] {
        old_key_signs(asset, "mint", (t.leaver.clone(), 5i128).into_val(env));
        assert!(StellarAssetClient::new(env, asset)
            .try_mint(&t.leaver, &5)
            .is_err());
    }
    old_key_signs(
        &t.treasury,
        "withdraw",
        (t.leaver.clone(), 5i128).into_val(env),
    );
    assert!(TreasuryClient::new(env, &t.treasury)
        .try_withdraw(&t.leaver, &5)
        .is_err());
    old_key_signs(
        &t.payroll,
        "set_salary",
        (t.leaver.clone(), 5i128).into_val(env),
    );
    assert!(PayrollClient::new(env, &t.payroll)
        .try_set_salary(&t.leaver, &5)
        .is_err());
    old_key_signs(&t.fees, "set_fee", (500u32,).into_val(env));
    assert!(FeeSwitchClient::new(env, &t.fees)
        .try_set_fee(&500)
        .is_err());

    assert_eq!(TokenClient::new(env, &t.dollar).balance(&t.treasury), 1_000);
}

/// A contract whose `set_admin` only records a request, as a half-done two-step design would.
#[contract]
struct OnlyProposes;

#[contractimpl]
impl OnlyProposes {
    pub fn __constructor(env: Env, admin: Address) {
        env.storage()
            .instance()
            .set(&symbol_short!("admin"), &admin);
    }
    pub fn admin(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&symbol_short!("admin"))
            .unwrap()
    }
    pub fn set_admin(env: Env, new_admin: Address) {
        Self::admin(env.clone()).require_auth();
        env.storage()
            .instance()
            .set(&symbol_short!("pending"), &new_admin);
    }
}

#[test]
fn rolls_back_when_a_contract_only_pretends_to_move() {
    let t = Team::new(Build::Native);
    let lazy = t.env.register(OnlyProposes, (t.leaver.clone(),));
    let mut items = t.items();
    items.push_back(t.set_item(&lazy));

    let result = t.client().try_hand_over(&t.leaver, &t.successor, &items);

    assert_eq!(result, Err(Ok(Error::DidNotMove)));
    assert_eq!(t.holders(), t.all(&t.leaver));
}

#[test]
fn refuses_an_empty_list() {
    let t = Team::new(Build::Native);
    assert_eq!(
        t.client()
            .try_hand_over(&t.leaver, &t.successor, &Vec::new(&t.env)),
        Err(Ok(Error::NothingToHandOver))
    );
}

#[test]
fn refuses_to_hand_over_to_the_same_key() {
    let t = Team::new(Build::Native);
    assert_eq!(
        t.client().try_hand_over(&t.leaver, &t.leaver, &t.items()),
        Err(Ok(Error::SameKey))
    );
}

#[test]
fn a_contract_listed_twice_stops_the_whole_handover() {
    let t = Team::new(Build::Native);
    let mut items = t.items();
    items.push_back(t.set_item(&t.fees));

    let result = t.client().try_hand_over(&t.leaver, &t.successor, &items);

    assert_eq!(result, Err(Ok(Error::NotHeldByLeaver)));
    assert_eq!(t.holders(), t.all(&t.leaver));
}
