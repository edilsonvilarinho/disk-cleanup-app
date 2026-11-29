use disk_cleanup_domain::{
    Action, Availability, ByteSize, Candidate, ExclusionList, LocalizedText, Plan, Risk, Tier,
};

#[test]
fn esvaziar_lixeira_e_acao_propria_sem_caminho_tocado() {
    let action = Action::EmptyTrash { min_age_days: 30 };
    assert_eq!(action.kind(), "trash");
    // Não remove caminho do usuário: as exclusões não se aplicam a ela.
    assert!(action.touched_paths().is_empty());
}

#[test]
fn esvaziar_lixeira_entra_no_plano_como_qualquer_candidato() {
    let candidate = Candidate {
        id: "trash-old".into(),
        label: LocalizedText::new("Lixeira · itens antigos", "Recycle Bin · old items"),
        tier: Tier::C,
        action: Action::EmptyTrash { min_age_days: 30 },
        size: ByteSize::from_bytes(6_000),
        risk: Risk::Low,
        note: LocalizedText::default(),
        availability: Availability::Selectable,
    };
    let excl = ExclusionList::default().with(r"C:\$Recycle.Bin", LocalizedText::same("x"));
    let plan = Plan::from_selection("C:", &[candidate], &["trash-old"], &excl).unwrap();
    assert_eq!(
        plan.items(Tier::C)[0].action,
        Action::EmptyTrash { min_age_days: 30 }
    );
}
