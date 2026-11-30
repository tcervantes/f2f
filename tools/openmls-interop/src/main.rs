use openmls::prelude::*;
use openmls_basic_credential::SignatureKeyPair;
use openmls_rust_crypto::OpenMlsRustCrypto;
use std::io::{self, BufRead, Write};
use std::time::{SystemTime, UNIX_EPOCH};
use tls_codec::Deserialize;

fn main() {
    let suite = match std::env::args().nth(1).as_deref() {
        None => Ciphersuite::MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519,
        Some("--pq") => Ciphersuite::try_from(0x0021_u16).expect("OpenMLS MLS suite 0x0021"),
        _ => panic!("Expected optional --pq argument"),
    };
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs();
    let recipients = [1, 2].map(|role| {
        let provider = OpenMlsRustCrypto::default();
        let signer = SignatureKeyPair::new(suite.signature_algorithm()).unwrap();
        let credential =
            BasicCredential::new(format!("face-to-face-text/group/v1 seat {role}").into_bytes());
        let bundle = KeyPackage::builder()
            .key_package_lifetime(Lifetime::init(now - 120, now + 300))
            .leaf_node_capabilities(Capabilities::new(
                Some(&[ProtocolVersion::Mls10]),
                Some(&[suite]),
                Some(&[]),
                Some(&[]),
                Some(&[CredentialType::Basic]),
            ))
            .build(
                suite,
                &provider,
                &signer,
                CredentialWithKey {
                    credential: credential.into(),
                    signature_key: signer.to_public_vec().into(),
                },
            )
            .expect("generate and store OpenMLS KeyPackage");
        let package = bundle.key_package();
        println!(
            "{} {} {}",
            hex::encode(signer.to_public_vec()),
            hex::encode(MlsMessageOut::from(package.clone()).to_bytes().unwrap()),
            hex::encode(package.hash_ref(provider.crypto()).unwrap().as_slice())
        );
        (provider, signer)
    });
    io::stdout().flush().unwrap();

    let mut lines = io::stdin().lock().lines();
    let welcome_bytes = hex::decode(lines.next().expect("candidate Welcome").unwrap()).unwrap();
    let private_message_bytes = hex::decode(
        lines
            .next()
            .expect("candidate application message")
            .unwrap(),
    )
    .unwrap();
    let config = MlsGroupJoinConfig::builder()
        .use_ratchet_tree_extension(true)
        .build();

    for (seat, (provider, signer)) in (1..=2).zip(recipients) {
        let welcome = match MlsMessageIn::tls_deserialize_exact(&welcome_bytes)
            .unwrap()
            .extract()
        {
            MlsMessageBodyIn::Welcome(welcome) => welcome,
            _ => panic!("Expected MLS Welcome"),
        };
        let mut group = StagedWelcome::new_from_welcome(&provider, &config, welcome, None)
            .expect("validate candidate Welcome with the in-band ratchet tree")
            .into_group(&provider)
            .expect("join group");
        let member_indexes: Vec<_> = group.members().map(|member| member.index.u32()).collect();
        assert_eq!(member_indexes, [0, 1, 2]);
        let message = MlsMessageIn::tls_deserialize_exact(&private_message_bytes)
            .unwrap()
            .try_into_protocol_message()
            .unwrap();
        let processed = group
            .process_message(&provider, message)
            .expect("verify candidate application message");
        assert_eq!(processed.sender(), &Sender::Member(LeafNodeIndex::new(0)));
        let ProcessedMessageContent::ApplicationMessage(application) = processed.into_content()
        else {
            panic!("Expected application message");
        };
        assert_eq!(
            application.into_bytes(),
            b"synthetic outbound MLS interoperability message"
        );
        let response = group
            .create_message(
                &provider,
                &signer,
                format!("synthetic response from seat {seat}").as_bytes(),
            )
            .expect("create OpenMLS application message")
            .to_bytes()
            .unwrap();
        println!(
            "{} {} {} {}",
            hex::encode(group.group_id().as_slice()),
            group.epoch().as_u64(),
            hex::encode(group.epoch_authenticator().as_slice()),
            hex::encode(response)
        );
    }
}
