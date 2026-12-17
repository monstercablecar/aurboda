import { createHash } from 'node:crypto'

import { activitiesTables } from './schema/activities.ts'
/**
 * Per-domain table SQL lives in `schema/`; this file assembles the full
 * `createTableStatements` map and the dependency-respecting
 * `tableCreationOrder` array consumed by db/connection.ts and migrate.ts.
 *
 * See docs/data-storage.md for design decisions and data flow documentation.
 */
import { activityFeaturesTables } from './schema/activity-features.ts'
import { adhdTables } from './schema/adhd.ts'
import { assessmentLibraryTables } from './schema/assessment-library.ts'
import { checkInsTables } from './schema/check-ins.ts'
import { journalTables } from './schema/journal.ts'
import { locationsTables } from './schema/locations.ts'
import { mealsTables } from './schema/meals.ts'
import { metricsTables } from './schema/metrics.ts'
import { nativeTaskTables } from './schema/native-tasks.ts'
import { notificationsTables } from './schema/notifications.ts'
import { peopleTables } from './schema/people.ts'
import { pharmacologyTables } from './schema/pharmacology.ts'
import { privateLinkTables } from './schema/private-links.ts'
import { productivityTables } from './schema/productivity.ts'
import { reminderTables } from './schema/reminders.ts'
import { reportsTables } from './schema/reports.ts'
import { sleepRevisionTables } from './schema/sleep-revisions.ts'
import { socialTables } from './schema/social.ts'
import { systemTables } from './schema/system.ts'
import { tracksTables } from './schema/tracks.ts'
import { treatmentCheckinTables } from './schema/treatment-checkins.ts'

export {
  aurbodaOnlyMetrics,
  aurbodaOnlySources,
  contextualHrvMetrics,
  cumulativeMetrics,
  cumulativeSources,
  getMetricAggregation,
  getMetricUnit,
  hrZoneMetrics,
  isContextualHrvMetric,
  isHrZoneMetric,
  isTimeWeightedMetric,
  isValidMetric,
  isValidMetricOrCustom,
  metricUnits,
  sumMetrics,
  timeWeightedMetrics,
  validMetrics,
  type ActivityType,
  type CustomMetricDefinition,
  type DataSource,
  type MetricAggregation,
  type MetricType,
} from '@aurboda/api-spec'

export const SCHEMA_VERSION = 1

/**
 * All table creation statements in dependency order.
 * Assembled from per-domain SQL modules under `schema/`.
 */
export const createTableStatements: Record<string, string> = {
  ...sleepRevisionTables,
  ...checkInsTables,
  ...adhdTables,
  ...journalTables,
  ...peopleTables,
  ...privateLinkTables,
  ...activitiesTables,
  ...activityFeaturesTables,
  ...locationsTables,
  ...mealsTables,
  ...metricsTables,
  ...pharmacologyTables,
  ...treatmentCheckinTables,
  ...assessmentLibraryTables,
  ...notificationsTables,
  ...reminderTables,
  ...productivityTables,
  ...reportsTables,
  ...socialTables,
  ...systemTables,
  ...tracksTables,
  ...nativeTaskTables,
}

/**
 * Order in which tables should be created (respecting dependencies).
 *
 * Key constraints:
 *  - activity_type_definitions before activities (FK)
 *  - reports before report_entries (FK)
 *  - meals + food_items before meal_food_items (FK)
 *  - deduction_rules before deduction_rule_runs (FK)
 *  - tag_definitions before tags (FK)
 *  - activities before activity_tracks, routes, activity_routes, segments, segment_efforts (FK)
 */
export const tableCreationOrder = [
  'check_in_forms',
  'check_in_form_versions',
  'check_ins',
  'check_in_requests',
  'check_ins_indexes',
  ...Object.keys(adhdTables),
  ...Object.keys(journalTables),
  ...Object.keys(nativeTaskTables),
  ...Object.keys(peopleTables),
  'browser_push_subscriptions',
  'raw_records',
  'raw_records_indexes',
  'sleep_record_revisions',
  'time_series',
  'time_series_indexes',
  'time_series_updated_at',
  'activity_type_definitions',
  'activity_type_definitions_timers',
  'activity_type_definitions_indexes',
  'activity_type_definitions_seed',
  'activities',
  'activities_created_at',
  'activities_updated_at',
  'activities_indexes',
  'sleep_activity_revision_guard',
  'check_in_metric_outputs',
  'check_in_activity_outputs',
  ...Object.keys(privateLinkTables),
  'activity_override_targets',
  'activity_override_targets_indexes',
  'activity_override_targets_trigger',
  'activity_tracks',
  'activity_tracks_indexes',
  'activity_tracks_route_matched_at',
  'routes',
  'routes_indexes',
  'activity_routes',
  'activity_routes_indexes',
  'segments',
  'segments_indexes',
  'segment_efforts',
  'segment_efforts_indexes',
  'suggested_segments',
  'suggested_segments_indexes',
  'activity_tracks_segments_suggested_at',
  'activity_features',
  'item_value_aliases',
  'item_value_aliases_indexes',
  'item_value_identities',
  'item_value_identities_indexes',
  'meals',
  'meals_indexes',
  'meal_log_completed',
  'food_items',
  'food_items_indexes',
  'food_items_search_setup',
  'food_item_ingredients',
  'food_item_ingredients_indexes',
  'food_item_portions',
  'food_item_portions_indexes',
  'meal_food_items',
  'meal_food_items_indexes',
  'sensitivity_flags',
  'sensitivity_flags_indexes',
  'food_item_sensitivities',
  'food_item_sensitivities_indexes',
  'shared_food_item_overrides',
  'user_nutrient_recommendations',
  'locations',
  'locations_indexes',
  'places',
  'places_indexes',
  'named_locations',
  'named_locations_indexes',
  'detected_locations',
  'detected_locations_indexes',
  'tag_definitions',
  'tag_definitions_indexes',
  'tags',
  'tags_indexes',
  'productivity',
  'productivity_indexes',
  'activitywatch_projection',
  'activitywatch_observations',
  'android_usage_observations',
  'screentime_categories',
  'screentime_categories_indexes',
  'lab_results',
  'lab_results_indexes',
  'reports',
  'reports_indexes',
  'report_entries',
  'report_entries_reported_value',
  'report_entries_indexes',
  'oauth_tokens',
  'oauth_tokens_refused_at',
  'sync_state',
  'sync_state_device_names',
  'uploaded_icons',
  'custom_metrics',
  'custom_metrics_indexes',
  'substances',
  'substances_indexes',
  'substance_versions',
  'substance_versions_indexes',
  'regimens',
  'regimens_indexes',
  'regimen_items',
  'regimen_items_indexes',
  'regimen_versions',
  'regimen_versions_indexes',
  'treatment_types',
  'treatment_types_indexes',
  'treatment_types_seed',
  'treatment_sessions',
  'treatment_sessions_indexes',
  'administration_events',
  'administration_events_indexes',
  'administration_event_revisions',
  'administration_event_revisions_indexes',
  'questionnaire_templates',
  'questionnaire_templates_indexes',
  'questionnaire_templates_seed',
  'assessment_questions',
  'assessment_questions_indexes',
  'assessment_questions_seed',
  'assessment_question_versions',
  'assessment_question_versions_indexes',
  'assessment_question_versions_seed',
  'assessments',
  'assessments_indexes',
  'assessment_responses',
  'assessment_responses_indexes',
  'context_event_types',
  'context_event_types_indexes',
  'context_events',
  'context_events_indexes',
  'goals',
  'goals_indexes',
  'user_settings',
  'audit_log',
  'audit_log_indexes',
  'notes',
  'notes_entity_nullable',
  'notes_shape_check',
  'notes_indexes',
  'shared_dashboards',
  'shared_dashboards_indexes',
  'shared_dashboards_private_column',
  'shared_dashboards_period_lock_columns',
  'shared_exercises',
  'shared_exercises_indexes',
  'challenges',
  'challenges_indexes',
  'challenges_result_columns',
  'challenge_members',
  'challenge_members_indexes',
  'challenge_members_actor_column',
  'challenge_banner',
  'feed_image',
  'challenge_participations',
  'challenge_participations_indexes',
  'challenge_participations_protocol_column',
  'challenge_participations_host_checked_column',
  'challenge_left',
  'challenge_left_token_column',
  'feed_posts',
  'feed_posts_article_columns',
  'feed_posts_message_column',
  'feed_posts_challenge_column',
  'feed_posts_autoshare_column',
  'feed_posts_exercises_column',
  'feed_posts_reply_columns',
  'feed_posts_exercise_column',
  'feed_posts_tags_column',
  'feed_posts_dashboard_column',
  'article_drafts',
  'autoshare_rules',
  'autoshare_rules_data_filters',
  'autoshare_rules_max_age_hours',
  'autoshare_rules_include_exercises',
  'autoshare_rules_tags',
  'autoshare_rules_delay_minutes',
  'autoshare_suppressions',
  'feed_posts_indexes',
  'feed_posts_keyset_index',
  'feed_posts_reply_indexes',
  'feed_tombstone',
  'feed_actor',
  'feed_follower',
  'feed_follower_columns',
  'feed_following',
  'feed_following_notify',
  'feed_following_tag',
  'timeline_entry',
  'timeline_entry_structured',
  'timeline_entry_images',
  'timeline_entry_tags',
  'timeline_entry_enrich_attempted',
  'timeline_entry_enrich_attempts',
  'timeline_entry_reply',
  'timeline_entry_mentions',
  'timeline_entry_reply_checked',
  'timeline_entry_reply_checked_backstamp',
  'timeline_entry_boost',
  'timeline_entry_indexes',
  'timeline_entry_unenriched_indexes',
  'timeline_entry_reply_target_indexes',
  'timeline_entry_reply_unchecked_indexes',
  'timeline_entry_boost_indexes',
  'timeline_entry_actor_indexes',
  'feed_reaction',
  'feed_post_reaction',
  'feed_post_reaction_indexes',
  'feed_quote_authorization',
  'feed_quote_authorization_indexes',
  'profile_avatar',
  'mcp_sessions',
  'mcp_sessions_indexes',
  'outbound_sync_queue',
  'outbound_sync_queue_indexes',
  'deduction_rules',
  'deduction_rules_indexes',
  'deduction_rules_output_category',
  'deduction_rule_runs',
  'deduction_rule_runs_indexes',
  'webauthn_credentials',
  'webauthn_credentials_indexes',
  'notifications',
  'notifications_actions',
  'notifications_indexes',
  'notifications_live_events',
  'notification_delivery_state',
  'notification_browser_deliveries',
  'notification_preferences',
  'custom_reminder_state',
  'treatment_type_checkin_plan',
  'treatment_checkin_plans',
  'treatment_checkins',
  'treatment_checkins_indexes',
  ...Object.keys(assessmentLibraryTables),
  'custom_reminders',
  'custom_reminders_indexes',
]

// Health Connect mappings are in schema-health-connect.ts — re-export for convenience
export {
  activityTypeToHealthConnectType,
  healthConnectActivityMapping,
  healthConnectMetricMapping,
  isHealthConnectSyncableActivity,
  isHealthConnectSyncableMetric,
  metricToHealthConnectType,
} from './schema-health-connect.ts'

/**
 * Bump when the imperative parts of `migrateSchema` change — the backfills and
 * data fixes that are not expressed in `createTableStatements`. DDL changes are
 * picked up automatically by the fingerprint below.
 */
export const MIGRATION_REVISION = 8

/**
 * Hash the inputs a migration is derived from. Split out from
 * `schemaFingerprint` so a test can prove the revision participates without
 * pinning the real schema's hash.
 * @internal Exported for testing.
 */
export const _hashSchema = (revision: number, statements: [string, string][]): string =>
  createHash('sha256')
    .update(JSON.stringify([revision, statements]))
    .digest('hex')
    .slice(0, 16)

/**
 * Identifies the schema this build expects: a hash over every DDL statement in
 * creation order plus `MIGRATION_REVISION`. A user's database records the
 * fingerprint it was last migrated to, so `migrateSchema` can skip its ~130
 * statements when there is nothing to do (#1125).
 *
 * A function rather than a module-level constant: cheap, called rarely, and no
 * module state to go stale.
 */
export const schemaFingerprint = (): string =>
  _hashSchema(
    MIGRATION_REVISION,
    tableCreationOrder.map((key) => [key, createTableStatements[key]]),
  )
