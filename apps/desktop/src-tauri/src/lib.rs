//! Shell desktop. `service`, `dto` e `error` são testados; `bootstrap` é a raiz
//! de composição (liga adaptadores concretos aos comandos Tauri).

mod bootstrap;
mod dto;
mod error;
mod export;
mod service;
mod update;

pub use bootstrap::run;
pub use dto::{
    ApprovalDto, BlockDto, CandidateDto, CauseDto, ClassificationDto, DuplicatesDto, ExclusionDto,
    ExecutionEventDto, ItemResultDto, MountedVolumeDto, PlanDto, PlanTierDto, ProfileDto,
    ReportDto, RestoreDto, RestorePointDto, RuleCheckDto, SimulationDto, SkippedDto, SpaceItemDto,
    StepDto, SurveyDto, SurveyRequestDto, SystemInfoDto, TextDto, TidyDto, TierRunDto, TreeNodeDto,
    UsageEntryDto, UserCustomizationDto, UserRuleDto, VolumeDto,
};
pub use error::ErrorDto;
pub use export::{
    read_import_json, suggested_png_name, suggested_text_name, validate_png, validate_text,
    with_png_extension, with_text_extension, TextFormat, MAX_IMPORT_BYTES, MAX_PNG_BYTES,
    MAX_TEXT_BYTES, PNG_SIGNATURE,
};
pub use service::{
    approve_plan, build_plan, check_rule, classify, classify_custom, classify_projects,
    execute_tier, execute_tier_with, find_duplicates, find_tidy, list_volumes, preview_tier,
    report, restore_from_trash, restore_point_result, run_survey, run_survey_in, safety_guard,
    simulate_plan, system_info, system_space, volume_usage, CallbackExecution, CallbackProgress,
    ClassifyPorts, ElevatedOutcome, ExecutePorts, ProjectSearch, Session, SimulationPorts,
    RESTORE_POINT_ARGS,
};
pub use update::{
    beta_manifest_url, manifest_url, releases_api_url, stable_manifest_url, DownloadProgress,
    UpdateInfoDto, UpdateProgressDto, UPDATE_REPOSITORY,
};
